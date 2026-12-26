import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function choose(page, count) {
  await page.locator('#b-slow').click();
  const bar=page.locator('#b-position');
  await expect(page.locator('#b-script .b-static')).toHaveCount(0);
  await bar.press('Home');
  for(let i=1;i<count;i++)await bar.press('ArrowRight');
  await expect(page.locator('#b-count')).toHaveText(String(count).padStart(2,'0')+' / 28');
  await page.locator('#b-cut').click();
  await expect(page.locator('#b-line')).toBeFocused();
}
async function answer(page,line='The ferry waits') {
  await page.locator('#b-line').fill(line);
  await page.locator('#b-line').press('Enter');
}

test('the same correction can be early, clean or late without a timer',async({page})=>{
  const audio=[];
  page.on('request',req=>{if(req.url().endsWith('.mp3')) audio.push(req.url());});
  await page.goto('./#side-b');
  const deck=page.locator('#flip');
  await expect(deck).toBeVisible();
  await expect(page.locator('#b-script .b-static[aria-hidden="true"]')).toHaveCount(4);
  for(const [count,ending] of [[14,'early'],[15,'solved'],[27,'solved'],[28,'late']]){
    await choose(page,count);
    await expect(page.getByRole('button',{name:'Say it',exact:true})).toHaveCount(1);
    await answer(page);
    await expect(page.locator('#b-script .b-static')).toHaveCount(0);
    await expect(deck).toHaveAttribute('data-mode',ending);
    await expect(page.locator('#b-harbour')).toHaveAttribute('data-light',ending==='late'?'off':'on');
    await expect(page.locator('#b-frequency')).toHaveText(ending==='solved'?'00:00':'23:59');
    await expect(page.locator('#b-script .b-erased')).toHaveCount(ending==='late'?1:0);
    await page.locator('#b-again').click();
  }
  expect(audio).toEqual([]);
  await choose(page,18);
  await answer(page,'Could we keep the ferry moored for the night?');
  await expect(page.locator('#b-response')).toContainText('Should the ferry leave or wait?');
  await expect(deck).toHaveAttribute('data-mode','cut');
  await answer(page,'Wait.');
  await expect(page.locator('#b-response')).toContainText('holding your cut');
  await expect(deck).toHaveAttribute('data-mode','cut');
  await answer(page,'Do not change the ferry');
  await expect(deck).toHaveAttribute('data-mode','cut');
  await answer(page);
  await expect(deck).toHaveAttribute('data-mode','solved');
});

test('recorded countdown accepts Space and cuts off the old bulletin',async({page})=>{
  const audio=[];
  page.on('response',res=>{if(res.url().endsWith('mara.mp3')) audio.push(res.status());});
  await page.goto('./#side-b');
  await page.locator('#b-play').click();
  await expect(page.locator('#b-script span').nth(16)).toHaveClass(/b-kept/,{timeout:16500});
  await page.keyboard.press('Space');
  await expect(page.locator('#b-line')).toBeFocused();
  await answer(page);
  await expect(page.locator('#flip')).toHaveAttribute('data-mode','solved');
  expect(audio).toEqual([200]);
  await page.locator('#b-listen').click();
  await expect(page.locator('#b-listen')).toHaveText('Stop listening');
  await page.keyboard.press('Escape');
  await expect(page.locator('#flip')).toBeHidden();
  await page.locator('#b-open').click();
  await expect(page.locator('#b-listen')).toBeHidden();
  await expect(page.locator('#flip')).toHaveAttribute('data-mode','ready');
});

test('a saved side A survives flipping the tape, a small screen and keyboard-only use',async({page})=>{
  await page.goto('./');
  await page.locator('#play').click();
  await page.getByRole('button',{name:'Cut after leaves',exact:true}).click();
  await page.locator('#correction').fill('The ferry waits');
  await page.locator('#send').click();
  await expect(page.locator('#loop-count')).toHaveText('02');
  const before=await page.locator('#saved-fragment').textContent();
  await page.setViewportSize({width:320,height:640});
  await page.locator('#b-open').press('Enter');
  await expect(page.locator('#flip')).toBeVisible();
  await expect(page).toHaveURL(/#side-b$/);
  await expect(page.locator('#b-play')).toBeFocused();
  await choose(page,15);
  await answer(page,'Turn the lighthouse on');
  await expect(page.locator('#flip')).toHaveAttribute('data-mode','wrong');
  const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  expect(audit.violations).toEqual([]);
  expect(await page.locator('#flip').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#b-open')).toBeFocused();
  await expect(page.getByRole('button',{name:'Say it',exact:true})).toHaveCount(1);
  await expect(page.locator('main[inert]')).toHaveCount(0);
  await expect(page).not.toHaveURL(/#side-b/);
  await expect(page.locator('#loop-count')).toHaveText('02');
  await expect(page.locator('#saved-fragment')).toHaveText(before);
  await expect(page.locator('#machine-status')).toHaveText('Tape stopped');
});

test('a failed audio request leaves captions usable and closing discards a pending take',async({page})=>{
  await page.route('**/mara.mp3',route=>route.fulfill({status:503,body:'Offline'}));
  await page.goto('./#side-b');
  await page.locator('#b-play').click();
  await expect(page.locator('#b-response')).toContainText('unavailable');
  await expect(page.locator('#b-sound')).not.toBeChecked();
  await page.locator('#b-play').click();
  await expect(page.locator('#b-cut')).toBeEnabled();
  await page.locator('#b-close').click();
  await page.locator('#b-open').click();
  await expect(page.locator('#b-count')).toHaveText('00 / 28');
  await expect(page.locator('#b-cut')).toBeDisabled();
});

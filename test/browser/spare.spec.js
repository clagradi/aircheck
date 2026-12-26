import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function say(page, text, b = false) {
  const box = page.locator(b ? '#b-line' : '#correction');
  await box.fill(text);
  await box.press('Enter');
}

test('try the same change on two copies, then spend the original short cut', async ({page}) => {
  await page.goto('./');
  await page.locator('#play').click();
  await page.getByRole('button', {name:'Cut after off', exact:true}).click();
  await say(page,'The lighthouse is on');
  await expect(page.locator('#loop-count')).toHaveText('02');
  await page.getByRole('button', {name:'Cut after leaves', exact:true}).click();
  const receipt = page.locator('#cut-text');
  await expect(receipt).toContainText('ferry leaves');
  const saved = await receipt.textContent();
  for (const [phrase, result] of [
    ['What if the ferry waits?', 'light would go dark'],
    ['And at the end?', 'every other repair would hold'],
    ['And on this cut?', 'light would go dark'],
    ['What if I closed the channel on this cut?', 'before the word'],
  ]) {
    if (phrase.startsWith('And ')) await page.getByRole('button',{name:phrase,exact:true}).click();
    else await say(page,phrase);
    await expect(page.locator('#response')).toContainText(result);
    await expect(page.locator('#correction')).toBeFocused();
    expect(await page.locator('#correction').evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd))).toBe(phrase);
    await expect(page.locator('#loop-count')).toHaveText('02');
    await expect(page.locator('#light-value')).toContainText('Light on');
    await expect(page.locator('#cut-receipt')).toBeVisible();
    await expect(receipt).toHaveText(saved);
  }
  await say(page,'The ferry waits');
  await expect(page.locator('#loop-count')).toHaveText('03');
  await expect(page.locator('#light-value')).toContainText('Light off');
  await expect(page.locator('#saved-fragment')).toContainText('ferry waits');
});

test('one word apart on side B: comparing forecasts does not use up the change',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const unexpected=[];
  page.on('pageerror',e=>unexpected.push(e.message));
  await page.goto('./#side-b');
  await page.locator('#b-slow').click();
  const cursor=page.locator('#b-position');
  await cursor.press('End');
  await cursor.press('ArrowLeft');
  await page.locator('#b-cut').click();
  for(const [question,expected] of [
    ['What if I let you finish then make the ferry wait?', 'yesterday turns the light off'],
    ['What if I made the ferry wait right here or at the end?', 'this cut or at the end'],
    ['On this cut', 'midnight would finally pass'],
    ['And if I let you finish?', 'yesterday turns the light off'],
    ['What if the ferry waits?', 'midnight would finally pass'],
  ]){
    if (question === 'And if I let you finish?') {
      await page.getByRole('button',{name:'And at the end?',exact:true}).click();
    } else await say(page,question,true);
    await expect(page.locator('#b-response')).toContainText(expected);
    await expect(page.locator('#b-response')).toBeInViewport({ratio:0.99});
    await expect(page.locator('#b-line')).toBeFocused();
    await expect(page.locator('#flip')).toHaveAttribute('data-mode','cut');
    await expect(page.locator('#b-harbour')).toHaveAttribute('data-light','on');
    await expect(page.locator('#b-count')).toHaveText('27 / 28');
    await expect(page.locator('#b-frequency')).toHaveText('23:59');
    await expect(page.locator('#b-script .b-edited')).toHaveCount(0);
  }
  const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  expect(audit.violations.map(v=>v.id)).toEqual([]);
  await say(page,'The ferry waits',true);
  await expect(page.locator('#flip')).toHaveAttribute('data-mode','solved');
  await expect(page.locator('#b-frequency')).toHaveText('00:00');
  expect(unexpected).toEqual([]);
});

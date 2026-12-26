import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('negative instructions preserve the archive; directed replacement and next-loop Space work', async ({ page }) => {
  await page.goto('./');
  await page.locator('#play').click();
  await expect(page.getByRole('button', { name:'Cut after off', exact:true })).toBeEnabled();
  await page.getByRole('button', { name:'Cut after off', exact:true }).click();
  for (const phrase of ['Do not turn the lighthouse on', 'Do not start over']) {
    await page.locator('#correction').fill(phrase);
    await page.locator('#send').click();
    await expect(page.locator('#loop-count')).toHaveText('01');
    await expect(page.locator('#light-value')).toContainText('Light off');
    await expect(page.locator('#cut-receipt')).toBeVisible();
    await expect(page.locator('#response')).toContainText('Nothing changed');
  }
  await page.locator('#correction').fill('change off to on');
  await page.locator('#send').click();
  await expect(page.locator('#light-value')).toContainText('Light on');
  await expect(page.locator('#play')).toBeFocused();
  await expect(page.getByRole('button', { name:'Cut after leaves', exact:true })).toBeEnabled();
  await page.keyboard.press('Space');
  await expect(page.locator('#cut-receipt')).toBeVisible();
  await expect(page.locator('#correction')).toBeFocused();
  await page.locator('#correction').fill('start over');
  await page.locator('#send').click();
  await expect(page.locator('#response')).toContainText('A fresh archive');
  await expect(page.locator('#cut-receipt')).toBeHidden();
  await expect(page.locator('#loop-count')).toHaveText('01');
});

test('two cuts replay the same correction without changing the archive across four widths', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('./');
  await expect(page.locator('#play')).toBeEnabled();
  const saved = await page.locator('#saved-fragment').innerText();
  await page.locator('#compare-open').click();
  await expect(page.locator('#compare-cut-result')).toContainText('Forgotten: light on and channel closed');
  await expect(page.locator('#compare-full-world')).toHaveText('Ferry waits. Light on. Channel closed.');
  await page.locator('#compare-boundary').focus();
  await page.keyboard.press('End');
  await expect(page.locator('#compare-count')).toHaveText('15');
  await expect(page.locator('#compare-cut-memory')).toHaveText(await page.locator('#compare-full-memory').innerText());
  await page.keyboard.press('Home');
  await expect(page.locator('#compare-count')).toHaveText('6');
  await expect(page.locator('#saved-fragment')).toHaveText(saved);
  await expect(page.locator('#loop-count')).toHaveText('01');
  for (const width of [1440, 900, 390, 320]) {
    await page.setViewportSize({ width, height:900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator('#compare-boundary')).toBeVisible();
  }
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  expect(audit.violations).toEqual([]);
  expect(errors).toEqual([]);
});

test('closing a comparison while its recording loads cannot start stale playback', async ({ page }) => {
  let release, arrived;
  const pending = new Promise(resolve => { release = resolve; });
  const requested = new Promise(resolve => { arrived = resolve; });
  await page.addInitScript(() => {
    window.__comparisonStarts = 0;
    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) { window.__comparisonStarts++; return original.apply(this,args); };
  });
  await page.route('**/mara.mp3', async route => { arrived(); await pending; await route.continue(); });
  await page.goto('./');
  await page.locator('#compare-open').click();
  await page.locator('#compare-hear-cut').click();
  await requested;
  await page.locator('#compare-close').click();
  const response = page.waitForResponse('**/mara.mp3');
  release();
  await (await response).finished();
  await page.evaluate(async () => {
    const { loadTape } = await import('./tape.js');
    await loadTape(new OfflineAudioContext(1,48000,48000));
    await new Promise(resolve => requestAnimationFrame(resolve));
  });
  expect(await page.evaluate(() => window.__comparisonStarts)).toBe(0);
  await expect(page.locator('#comparison')).toBeHidden();
  await expect(page.locator('#play')).toBeEnabled();
});

test('a pending server play cannot be overtaken by opening the practice tape', async ({ page }) => {
  test.skip(process.env.AIRCHECK_STATIC === '1', 'Static dispatch completes synchronously.');
  let release, arrived;
  const pending = new Promise(resolve => { release = resolve; });
  const requested = new Promise(resolve => { arrived = resolve; });
  await page.route('**/api/rehearsal/*/play', async route => { arrived(); await pending; await route.continue(); });
  await page.goto('./');
  await page.locator('#play').click();
  await requested;
  await expect(page.locator('#compare-open')).toBeDisabled();
  release();
  await expect(page.locator('#compare-open')).toBeEnabled();
  await page.locator('#compare-open').click();
  await expect(page.locator('#comparison')).toBeVisible();
  await expect(page.locator('#cut')).toBeDisabled();
  await page.locator('#play').click();
  await expect(page.locator('#comparison')).toBeHidden();
});

import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('the complete browser puzzle preserves all three corrections', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Play bulletin' })).toBeEnabled();
  await page.getByRole('button', { name: 'Play bulletin' }).click();
  for (const [word, correction] of [['leaves', 'The ferry waits'], ['off', 'Turn the lighthouse on'], ['clear', 'The north channel is closed']]) {
    const target = page.getByRole('button', { name: `Cut after ${word}`, exact: true });
    await expect(target).toBeEnabled({ timeout: 12000 });
    await target.click();
    await page.getByLabel('Your line to Mara').fill(correction);
    await page.getByRole('button', { name: 'Say it' }).click();
  }
  await expect(page.getByRole('heading', { name: 'For once, midnight passes.' })).toBeVisible();
  await expect(page.locator('#saved-fragment')).toContainText('ferry waits');
  await expect(page.locator('#saved-fragment')).toContainText('lighthouse is on');
  await expect(page.locator('#saved-fragment')).toContainText('north channel is closed');
  await expect(page.locator('#splice-list .splice-retained')).toHaveCount(3);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'test-results/aircheck-restored-3x2.png' });
  await page.getByRole('button', { name: 'Start a new archive' }).click();
  await expect(page.locator('#loop-count')).toHaveText('01');
  await expect(page.locator('#ending')).toBeHidden();
});

test('desktop and mobile support keyboard controls and automated accessibility checks', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Play bulletin' })).toBeEnabled();
  await page.screenshot({ path: 'test-results/aircheck-desktop.png', fullPage: true });
  await page.screenshot({ path: 'test-results/aircheck-ready-3x2.png' });
  const desktop = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(desktop.violations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.screenshot({ path: 'test-results/aircheck-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'How to play' }).click();
  await expect(page.locator('#rules')).toBeVisible();
  const mobile = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(mobile.violations).toEqual([]);
});

test('Space cuts the tape and a correction to an unplayed detail is rejected', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Play bulletin' })).toBeEnabled();
  await page.getByRole('button', { name: 'Play bulletin' }).click();
  await expect(page.getByRole('button', { name: 'Cut after leaves', exact: true })).toBeEnabled();
  await page.getByRole('heading', { name: 'Catch the word. Change the ending.' }).click();
  await page.keyboard.press('Space');
  await expect(page.locator('#cut-receipt')).toBeVisible();
  await expect(page.getByLabel('Your line to Mara')).toBeFocused();
  await page.getByLabel('Your line to Mara').fill('The north channel is closed');
  await page.getByRole('button', { name: 'Say it' }).click();
  await expect(page.locator('#response')).toContainText('You cut before');
  await expect(page.locator('#loop-count')).toHaveText('01');
  await expect(page.locator('#saved-fragment')).toContainText('Nothing yet');
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the played-word timeline leaves visible correction marks and refuses future words', async ({ page }) => {
  const errors = [];
  const apiRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (new URL(request.url()).pathname.includes('/api/')) apiRequests.push(request.url()); });
  await page.goto('./');
  await expect(page.locator('#play')).toBeEnabled();
  await page.getByRole('button', { name: 'Play bulletin' }).click();
  await expect(page.getByRole('button', { name: 'Cut tape after clear', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Cut tape after leaves', exact: true })).toBeEnabled({ timeout: 12000 });
  await page.getByRole('button', { name: 'Cut tape after leaves', exact: true }).click();
  await page.getByLabel('Your line to Mara').fill('the ferry waits');
  await page.getByRole('button', { name: 'Say it' }).click();
  await expect(page.locator('#splice-list')).toContainText('WAITS');
  await expect(page.locator('.splice-mark')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Cut tape after off', exact: true })).toBeEnabled({ timeout: 12000 });
  await page.getByRole('button', { name: 'Cut tape after off', exact: true }).click();
  await page.getByLabel('Your line to Mara').fill('turn the lighthouse on');
  await page.getByRole('button', { name: 'Say it' }).click();
  await expect(page.locator('#splice-list')).toContainText('ON');
  await expect(page.getByRole('button', { name: 'Cut tape after waits', exact: true })).toBeEnabled({ timeout: 12000 });
  await page.getByRole('button', { name: 'Cut tape after waits', exact: true }).click();
  await page.getByLabel('Your line to Mara').fill('the ferry leaves');
  await page.getByRole('button', { name: 'Say it' }).click();
  await expect(page.locator('#splice-list .splice-lost')).toContainText(['WAITS', 'ON']);
  await expect(page.locator('#light-value')).toContainText('Light off');
  await expect(page.locator('#saved-fragment')).not.toContainText('lighthouse');
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'test-results/aircheck-lost-3x2.png' });
  expect(errors).toEqual([]);
  if (process.env.AIRCHECK_STATIC === '1') {
    expect(apiRequests).toEqual([]);
    await expect(page.locator('.mode-note')).toContainText('Browser simulation');
    await page.reload();
    await expect(page.locator('#play')).toBeEnabled();
    await expect(page.locator('#loop-count')).toHaveText('01');
    await expect(page.locator('#splice-list')).toHaveText('No corrections yet');
  }
});

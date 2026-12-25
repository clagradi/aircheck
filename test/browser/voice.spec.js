import { test, expect } from '@playwright/test';

test('Mara is opt-in. The last clue stays catchable through the on-air countdown', async ({ page }) => {
  const loaded = [];
  page.on('response', r => { if (r.url().endsWith('/mara.mp3')) loaded.push(r.status()); });
  await page.goto('./');
  const play = page.locator('#play');
  await expect(play).toBeEnabled();
  const voice = page.getByLabel('Hear Mara');
  await expect(voice).not.toBeChecked();
  expect(loaded).toEqual([]);
  await voice.check();
  await play.click();
  await expect(page.locator('#machine-status')).toHaveText('On the rehearsal tape', { timeout: 9000 });
  await expect(voice).toBeChecked();
  await expect(page.locator('#sound-note')).toContainText('Recorded voice');
  expect(loaded).toEqual([200]);
  const clear = page.getByRole('button', { name: 'Cut after clear', exact: true });
  await expect(clear).toBeDisabled();
  await expect(page.locator('#playing-instruction')).toContainText('Midnight Radio', { timeout: 11000 });
  await expect(clear).toBeEnabled();
  await page.locator('#cut').click();
  await expect(page.locator('#cut-receipt')).toContainText('north channel is clear.');
  await expect(page.locator('#cut-receipt')).not.toContainText('Midnight Radio');
  await page.locator('#correction').fill('Close the north channel');
  await page.locator('#send').click();
  await expect(page.locator('#saved-fragment')).toContainText('north channel is closed.');
  await expect(page.locator('#machine-status')).toContainText('On the rehearsal tape');
  await voice.uncheck();
  await page.locator('#reset').click();
  await expect(page.locator('#machine-status')).toHaveText('Tape ready');
  await expect(page.locator('#cut')).toBeDisabled();
  expect(loaded).toEqual([200]);
});

test('missing audio falls back to a silent playable caption track', async ({ page }) => {
  await page.route('**/mara.mp3', route => route.abort());
  await page.goto('./');
  await expect(page.locator('#play')).toBeEnabled();
  await page.getByLabel('Hear Mara').check();
  await page.locator('#play').click();
  await expect(page.locator('#sound-note')).toContainText('Captions still work');
  await expect(page.getByLabel('Hear Mara')).not.toBeChecked();
  await expect(page.locator('#cut')).toBeEnabled();
  await page.locator('#play').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#correction')).toBeFocused();
});

test('reset cancels the recording even if its download finishes later', async ({ page }) => {
  let release, arrived;
  const wait = new Promise(resolve => { release = resolve; });
  const start = new Promise(resolve => { arrived = resolve; });
  await page.route('**/mara.mp3', async route => { arrived(); await wait; await route.continue(); });
  await page.goto('./');
  await expect(page.locator('#play')).toBeEnabled();
  await page.getByLabel('Hear Mara').check();
  await start;
  await page.locator('#play').click();
  await expect(page.locator('#machine-status')).toContainText('Loading');
  await page.locator('#reset').click();
  await expect(page.locator('#machine-status')).toHaveText('Tape ready');
  const downloaded = page.waitForResponse('**/mara.mp3');
  release();
  await (await downloaded).finished();
  await page.evaluate(async () => {
    const { loadTape } = await import('./tape.js');
    const context = new OfflineAudioContext(1, 48000, 48000);
    await loadTape(context);
    await new Promise(resolve => requestAnimationFrame(resolve));
  });
  await expect(page.locator('#machine-status')).toHaveText('Tape ready');
  await expect(page.locator('#cut')).toBeDisabled();
});

test('the actual recording decodes and plays all four parts of both endings', async ({ page }) => {
  await page.goto('./');
  const rolls = await page.evaluate(async () => {
    const { tapePlan, loadTape, cueTape } = await import('./tape.js');
    const results = [];
    for (const [game, win] of [
      ['At midnight, the last ferry leaves. The lighthouse is off. The north channel is clear.', false],
      ['At midnight, the last ferry waits. The lighthouse is on. The north channel is closed.', true],
    ]) {
      const plan = tapePlan(game, win);
      const sr = 24000;
      const ctx = new OfflineAudioContext(1, Math.ceil((plan.duration + .2) * sr), sr);
      const buffer = await loadTape(ctx);
      cueTape(ctx, buffer, plan);
      const mix = (await ctx.startRendering()).getChannelData(0);
      results.push(plan.clips.map(c => {
        const part = mix.slice(Math.round((c.offset + .06)*sr), Math.round((c.offset + .06 + c.length)*sr));
        return Math.sqrt(part.reduce((sum, value) => sum + value*value, 0) / part.length);
      }));
    }
    return results;
  });
  expect(rolls.flat()).toHaveLength(8);
  for (const rms of rolls.flat()) {
    expect(rms).toBeGreaterThan(.015);
    expect(rms).toBeLessThan(.45);
  }
});

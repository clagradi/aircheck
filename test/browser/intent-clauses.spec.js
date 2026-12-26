import { test, expect } from '@playwright/test';

test('reported speech is inert and cancellation revokes the cut without erasing a repair', async ({ page }) => {
  await page.goto('./');
  await page.locator('#play').click();
  const off=page.getByRole('button',{name:'Cut after off',exact:true});
  await expect(off).toBeEnabled();await off.click();
  await page.locator('#correction').fill('A notice says “turn the lighthouse on”.');
  await page.locator('#send').click();
  await expect(page.locator('#light-value')).toContainText('Light off');
  await expect(page.locator('#loop-count')).toHaveText('01');
  await page.locator('#correction').fill('Do not leave the lighthouse off. Turn it on.');
  await page.locator('#send').click();
  await expect(page.locator('#light-value')).toContainText('Light on');
  const leaves=page.getByRole('button',{name:'Cut after leaves',exact:true});
  await expect(leaves).toBeEnabled();await leaves.click();
  await page.locator('#correction').fill('Cancel that');await page.locator('#send').click();
  await expect(page.locator('#cut-receipt')).toBeHidden();
  await expect(page.locator('#response')).toContainText('Replay and catch');
  await page.locator('#correction').fill('The ferry waits');await page.locator('#send').click();
  await expect(page.locator('#response')).toContainText('Interrupt the bulletin first');
  await expect(page.locator('#loop-count')).toHaveText('02');
  await expect(page.locator('#light-value')).toContainText('Light on');
});

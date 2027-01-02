import { expect, test } from '../../storage/browser/fixtures';

for (const width of [1280, 480]) {
  test(`Settings keeps its size and place from tab to tab in a ${width} px window`, async ({ tabs }) => {
    const tab = await tabs.openApp('/settings');
    const { page } = tab;
    await page.setViewportSize({ width, height: 900 });
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(dialog).toBeVisible();
    await dialog.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
    await page.evaluate(() => document.fonts.ready);
    const box = await dialog.boundingBox();
    const tabsAt = await page.getByRole('tablist').boundingBox();

    for (const name of ['Revision', 'AI', 'Capture', 'Profile']) {
      await page.getByRole('tab', { name }).click();
      await expect(page.getByRole('tabpanel', { name })).toBeVisible();
      expect(await dialog.boundingBox(), name).toEqual(box);
      expect(await page.getByRole('tablist').boundingBox(), name).toEqual(tabsAt);
    }
  });
}

test('Settings fits a 1280 x 720 window on every tab', async ({ tabs }) => {
  const { page } = await tabs.openApp('/settings');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => document.fonts.ready);

  for (const name of ['Revision', 'AI', 'Capture', 'Profile']) {
    await page.getByRole('tab', { name }).click();
    await expect(page.getByRole('tabpanel', { name })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Settings' }), name).toBeInViewport({ ratio: 1 });
  }
});

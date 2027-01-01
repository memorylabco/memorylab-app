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

    for (const name of ['Revision', 'AI', 'Profile']) {
      await page.getByRole('tab', { name }).click();
      await expect(page.getByRole('tabpanel', { name })).toBeVisible();
      expect(await dialog.boundingBox(), name).toEqual(box);
      expect(await page.getByRole('tablist').boundingBox(), name).toEqual(tabsAt);
    }
  });
}

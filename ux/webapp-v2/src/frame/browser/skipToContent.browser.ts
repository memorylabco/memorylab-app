import { expect, test } from '../../storage/browser/fixtures';

test('Skip to content shows only while the keyboard is on it, and leads past the sidebar', async ({ tabs }) => {
  const { page } = await tabs.openApp('/notes');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  const manageTags = page.getByRole('button', { name: 'Manage tags' });
  await expect(manageTags).toBeVisible();
  await expect(skip).not.toBeInViewport();

  await skip.focus();
  await expect(skip).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');

  await expect(page.getByRole('main')).toBeFocused();
  await expect(skip).not.toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(manageTags).toBeFocused();
});

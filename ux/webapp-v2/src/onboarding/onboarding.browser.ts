import { expect, test } from '../storage/browser/fixtures';

test('a new account makes the decks it picks in onboarding, and Home’s sidebar lists them', async ({ tabs }) => {
  const app = await tabs.openApp('/notes', { onboarding: true });
  const { page } = app;
  await expect(page.getByRole('heading', { name: 'Welcome to Memory Lab' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByRole('radio', { name: 'Copilot' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Biology' }).click();
  await page.getByRole('textbox', { name: 'Add a subject' }).fill('Organic chemistry');
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  await page.getByRole('button', { name: 'Create 2 decks' }).click();

  const decks = page.getByRole('navigation', { name: 'Main' }).getByRole('region', { name: 'Decks' }).getByRole('link');
  await expect(decks).toHaveText(['Biology', 'Organic chemistry'], { useInnerText: true });
  expect(await app.path()).toBe('/');
  expect(await app.read('aiMode', 'alice')).toBe('copilot');
  const again = await tabs.openApp('/notes', { onboarding: true });
  await expect(again.page.getByRole('navigation', { name: 'Main' })).toBeVisible({ timeout: 15_000 });
  await expect(again.page.getByRole('heading', { name: 'Welcome to Memory Lab' })).toHaveCount(0);
});

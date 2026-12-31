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

test('a long subject shows in full in its chip, within the page', async ({ tabs }) => {
  const app = await tabs.openApp('/', { onboarding: true });
  const { page } = app;
  await page.getByRole('button', { name: 'Get started' }).click({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Continue' }).click();
  const words = 'The causes, course and consequences of the French Revolution, from the calling of the Estates General to the fall of the Directory in Brumaire';
  const unbroken = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft';

  for (const subject of [words, unbroken]) {
    await page.getByRole('textbox', { name: 'Add a subject' }).fill(subject);
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    const fits = await page.getByRole('button', { name: subject }).evaluate((chip) => {
      const text = document.createRange();
      text.selectNodeContents(chip);
      const [inner, outer, group] = [text.getBoundingClientRect(), chip.getBoundingClientRect(), chip.parentElement!.getBoundingClientRect()];
      return { tall: inner.top >= outer.top && inner.bottom <= outer.bottom, wide: inner.right <= outer.right && outer.right <= group.right };
    });
    expect(fits).toEqual({ tall: true, wide: true });
  }
});

test('moving between the steps of setup puts the focus on the new step\'s heading', async ({ tabs }) => {
  const { page } = await tabs.openApp('/', { onboarding: true });
  const heading = (name: string) => page.getByRole('heading', { level: 1, name });
  await expect(heading('Welcome to Memory Lab')).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(heading('How should AI file your new notes?')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'Autopilot' })).toBeFocused();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(heading('What are you learning?')).toBeFocused();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(heading('How should AI file your new notes?')).toBeFocused();
});

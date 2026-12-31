import type { Page } from '@playwright/test';

import { expect, test } from '../../storage/browser/fixtures';

const long = Array.from({ length: 80 }, (_, n) => `Paragraph ${n} on how the inner membrane folds into cristae.`).join('\n\n');

const panel = (page: Page) => page.getByRole('complementary', { name: 'Study AI' });
const box = (page: Page) => panel(page).getByRole('textbox', { name: 'Ask Study AI' });

/** The gaps between the panel and what it should reach: the top bar, or the window once that has gone, and the window's bottom. */
const edges = (page: Page) =>
  panel(page).evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    const bar = document.querySelector('header')!.getBoundingClientRect().bottom;
    return { aboveTop: Math.round(top - Math.max(0, bar)), belowBottom: Math.round(innerHeight - bottom) };
  });

test('Study AI reaches from the top bar to the bottom of the window however far the note is scrolled, and its box stays put', async ({ tabs }) => {
  const tab = await tabs.openApp('/notes/long');
  const { page } = tab;
  await page.setViewportSize({ width: 1280, height: 800 });
  await tab.holds();
  await tab.write('createNote', 'alice', 'long', { title: 'Mitochondria', content: long, tags: [], topicId: null });
  await expect(page.getByRole('textbox', { name: 'Note', exact: true })).toContainText('Paragraph 79');
  await page.getByRole('button', { name: 'Open Study AI' }).click();
  await box(page).fill('Why cristae?');
  const at = (await box(page).boundingBox())!.y;

  for (const scrolled of [900, 0, 30, 64, 100_000, 20, 0]) {
    await page.evaluate((y) => window.scrollTo(0, y), scrolled);

    await expect.poll(() => edges(page), { message: `its edges, scrolled ${scrolled} px` }).toMatchObject({ aboveTop: 0, belowBottom: 0 });
    expect((await box(page).boundingBox())!.y, `its box, scrolled ${scrolled} px`).toBe(at);
  }
  await expect(box(page)).toBeFocused();

  await page.setViewportSize({ width: 1024, height: 600 });
  await expect.poll(() => edges(page)).toEqual({ aboveTop: 0, belowBottom: 0 });
});

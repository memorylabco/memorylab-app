import { expect } from '@playwright/test';
import { readArticle, signIn, test } from '../browser/reading';

test('the main text of a real page is read from the tab in front, and only when asked for', async ({ openChrome, sent }) => {
  const browser = await openChrome();
  await signIn(browser);
  const { page, panel } = await readArticle(
    browser,
    'https://site.example/sleep',
    `<title>How sleep helps</title><nav>Menu</nav>
      <main><h1>Sleep</h1><p>${'Sleep helps memory. '.repeat(20)}</p><p hidden>Not shown</p><script>const notText = 1;</script></main>
      <footer>Cookies</footer>`,
  );
  const button = panel.getByRole('button', { name: /^Key ideas from this page/ });
  await expect(button).toBeVisible();
  expect(sent).toEqual([]);

  await page.bringToFront();
  await button.evaluate((element: HTMLElement) => element.click());

  await expect.poll(() => sent).toEqual([
    {
      path: '/api/ai/key-ideas',
      body: { text: `Sleep\n\n${'Sleep helps memory. '.repeat(20).trim()}`, pageTitle: 'How sleep helps', url: 'https://site.example/sleep' },
    },
  ]);
});

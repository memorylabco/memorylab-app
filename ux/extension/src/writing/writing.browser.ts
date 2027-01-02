import { expect } from '@playwright/test';
import { readArticle, select, signIn, test } from '../browser/reading';

test('the note follows what is selected on the page, past a reload, and sends nothing until Save', async ({ openChrome, sent }) => {
  const browser = await openChrome();
  await signIn(browser);
  const { page, panel } = await readArticle(
    browser,
    'https://site.example/cost',
    '<title>Costs</title><p id="first">The first words</p><p id="second">The second words</p>',
  );
  const quote = panel.locator('mark');

  await select(page, '#first');
  await expect(quote).toHaveText('The first words');
  await select(page, '#second');
  await expect(quote).toHaveText('The second words');
  await page.evaluate(() => getSelection()!.removeAllRanges());
  await expect(quote).toBeHidden();

  await select(page, '#second');
  await expect(quote).toHaveText('The second words');
  await page.reload();
  await expect(panel.getByText('Select text on site.example to start from it.')).toBeVisible();
  await select(page, '#first');
  await expect(quote).toHaveText('The first words');
  expect(sent).toEqual([]);

  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel.getByRole('article', { name: 'Saved note' })).toBeVisible();
  expect(sent[0]).toMatchObject({
    path: '/api/sync/push',
    body: [{ newDocumentState: { title: 'The first words', content: '> The first words\n\nSource: [site.example](https://site.example/cost)' } }],
  });
});

test('the note starts from the frame the person was last in, not one with something still selected', async ({ openChrome }) => {
  const browser = await openChrome();
  await signIn(browser);
  await browser.context.route('https://other.example/child', (route) => route.fulfill({ contentType: 'text/html', body: '<p><span>ChildFrame</span></p>' }));
  const { page, panel } = await readArticle(
    browser,
    'https://site.example/cost',
    '<p><span>MainDocument</span></p><iframe src="https://other.example/child"></iframe>',
  );
  await page.bringToFront();
  await page.getByText('MainDocument').dblclick();
  await page.frameLocator('iframe').getByText('ChildFrame').dblclick();

  await panel.reload();

  await expect(panel.getByText('Select text on site.example to start from it.')).toBeVisible();
  await new Promise((resolve) => setTimeout(resolve, 500));
  await expect(panel.locator('mark')).toBeHidden();
});

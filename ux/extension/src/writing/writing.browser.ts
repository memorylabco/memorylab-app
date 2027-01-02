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

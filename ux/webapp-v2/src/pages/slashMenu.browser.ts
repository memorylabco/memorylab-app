import { expect, test } from '../storage/browser/fixtures';

const paragraph = (text?: string) => (text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' });

test('a page line becomes what is picked from the / menu, with the keyboard or the mouse, beside the line', async ({ tabs }) => {
  const tab = await tabs.openApp('/pages/wars');
  await tab.holds();
  await tab.write('createDocument', {
    id: 'wars',
    userId: 'alice',
    contentType: 'page',
    title: 'Punic wars',
    content: { type: 'doc', content: [paragraph('Rome fought Carthage three times.'), paragraph()] },
  });
  const { page } = tab;
  const body = page.getByRole('textbox', { name: 'Page', exact: true });
  const menu = page.getByRole('listbox', { name: 'Format this line' });

  await body.locator('p').last().click();
  await page.keyboard.type('/');
  await expect(menu).toBeVisible();
  const line = (await body.locator('p').last().boundingBox())!;
  const box = (await menu.boundingBox())!;
  expect(Math.abs(box.x - line.x)).toBeLessThan(4);
  expect(box.y).toBeGreaterThanOrEqual(line.y + line.height - 4);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.type('The first war');
  await expect(body.getByRole('heading', { level: 2 })).toHaveText('The first war');

  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await menu.getByRole('option', { name: 'Bulleted list' }).click();
  await page.keyboard.type('Sicily');
  await expect(body.getByRole('listitem')).toHaveText('Sicily');

  await expect
    .poll(async () => ((await tab.read('getDocument', 'alice', 'wars'))?.content as unknown as { content: { type: string }[] }).content.slice(0, 3).map(({ type }) => type))
    .toEqual(['paragraph', 'heading', 'bulletList']);
});

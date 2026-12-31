import { expect, test } from '../../storage/browser/fixtures';

test('keeps the count of cards and the time left on one line each, in one row, when the session covers many decks', async ({ tabs }) => {
  const tab = await tabs.openApp('/');
  await tab.holds();
  const ids = [];
  for (let n = 0; n < 5; n++) {
    await tab.write('createDocument', { id: `deck-${n}`, userId: 'alice', contentType: 'deck', title: `A deck with quite a long title, ${n}` });
    ids.push(await tab.write('createNote', 'alice', `note-${n}`, { title: `Note ${n}`, content: 'Text.', tags: [], topicId: `deck-${n}` }).then(() => `note-${n}`));
  }
  const session = await tabs.openApp(`/revision/session?notes=${ids.join(',')}`);

  for (const width of [1280, 800]) {
    await session.page.setViewportSize({ width, height: 800 });
    const count = session.page.getByText('1 of 5', { exact: true });
    await expect(count).toBeVisible({ timeout: 15_000 });
    const lines = await count.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set([...range.getClientRects()].map((line) => line.top)).size;
    });
    expect(lines, `at ${width} pixels wide`).toBe(1);
    const end = (await session.page.getByRole('link', { name: 'End session' }).boundingBox())!;
    const left = (await session.page.getByText('~3 min left').boundingBox())!;
    expect(left.x, `at ${width} pixels wide`).toBeGreaterThan(end.x + end.width);
  }
});

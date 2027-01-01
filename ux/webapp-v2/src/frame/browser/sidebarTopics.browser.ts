import { expect, test } from '../../storage/browser/fixtures';

const long = 'Music and the history of musical instruments in early modern Europe';
const unbroken = 'Donaudampfschifffahrtselektrizitatenhauptbetriebswerkbauunterbeamtengesellschaft';

test('a topic name of any length keeps inside its row in the sidebar, clear of the rows around it', async ({ tabs }) => {
  const tab = await tabs.openApp('/');
  await tab.holds();
  for (const [at, title] of ['Biology', long, unbroken].entries()) {
    await tab.write('createDocument', { id: `t${at}`, userId: 'alice', contentType: 'topic', title });
    await tab.write('createDocument', { id: `d${at}`, userId: 'alice', contentType: 'deck', title: `Deck ${at}`, topicId: `t${at}` });
  }
  const decks = tab.page.getByRole('navigation', { name: 'Main' }).getByRole('region', { name: 'Decks' });
  await expect(decks.getByRole('link')).toHaveCount(3);

  const rows = await decks.evaluate((section) =>
    [...section.querySelectorAll('button[aria-expanded], a')].map((row) => {
      const text = document.createRange();
      text.selectNodeContents(row);
      const [inner, outer] = [text.getBoundingClientRect(), row.getBoundingClientRect()];
      return { name: row.textContent!, topic: row.matches('button'), top: outer.top, bottom: outer.bottom, right: outer.right, text: { top: inner.top, bottom: inner.bottom, right: inner.right } };
    }),
  );

  for (const [at, { name, top, bottom, right, text }] of rows.entries()) {
    expect(text.top, name).toBeGreaterThanOrEqual(top);
    expect(text.bottom, name).toBeLessThanOrEqual(bottom);
    expect(text.right, name).toBeLessThanOrEqual(right);
    if (at > 0) expect(top, name).toBeGreaterThanOrEqual(rows[at - 1]!.bottom);
  }
  const biology = rows.find(({ name }) => name === 'Biology')!;
  expect(biology.bottom - biology.top).toBe(32);
});

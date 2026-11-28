import { expect, note, test } from './fixtures';

test("a write in any tab makes every tab's screen read again", async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  await expect(a.notes).toHaveText('0');
  await expect(b.notes).toHaveText('0');

  await a.write('createNote', 'alice', 'from-a', note('From the holder'));

  await expect(a.notes).toHaveText('1');
  await expect(b.notes).toHaveText('1');

  await b.write('createNote', 'alice', 'from-b', note('From the other tab'));

  await expect(a.notes).toHaveText('2');
  await expect(b.notes).toHaveText('2');
});

test("a tab's screen reads again after a write in the tab that took the database from it", async ({ tabs }) => {
  const a = await tabs.open({ hidden: true });
  await a.holds();
  await expect(a.notes).toHaveText('0');
  const b = await tabs.open();
  await b.holds();

  await b.write('createNote', 'alice', 'from-b', note('From the new holder'));

  await expect(a.notes).toHaveText('1');
});

import type { Page } from '@playwright/test';

import { expect, test, type AppTab } from '../../storage/browser/fixtures';

const slow = { timeout: 15_000 };
const front = (page: Page) => page.getByRole('textbox', { name: 'Front' });

/** A tab part-way through writing a flashcard on a note. */
async function writingCard(open: () => Promise<AppTab>) {
  const tab = await open();
  await tab.write('createNote', 'alice', 'n1', { title: 'Mitochondria', content: 'ser', tags: [], topicId: null });
  await tab.page.getByRole('button', { name: 'Add flashcard' }).click(slow);
  await front(tab.page).fill('What folds into cristae?');
  return tab;
}

test('a card being written is there after a reload', async ({ tabs }) => {
  const tab = await writingCard(() => tabs.openApp('/notes/n1'));

  await tab.page.reload();

  await expect(front(tab.page)).toHaveValue('What folds into cristae?', slow);
});

test('a card being written in a tab that closed is there when the note is opened again, but not in a tab open beside it', async ({ tabs }) => {
  const writing = await writingCard(() => tabs.openApp('/notes/n1'));

  const beside = await tabs.openApp('/notes/n1');
  await expect(beside.page.getByRole('button', { name: 'Add flashcard' })).toBeEnabled(slow);
  await beside.page.waitForTimeout(500);
  await expect(front(beside.page)).toHaveCount(0);
  await writing.close();

  const next = await tabs.openApp('/notes/n1');
  await expect(front(next.page)).toHaveValue('What folds into cristae?', slow);
});

test('a card left by a closed tab and then cancelled stays gone, though this tab could not store its own copy', async ({ tabs }) => {
  const writing = await writingCard(() => tabs.openApp('/notes/n1'));
  await writing.close();
  const full = await tabs.openApp('/notes/n1', { draftsFull: true });
  await expect(front(full.page)).toHaveValue('What folds into cristae?', slow);

  await full.page.getByRole('button', { name: 'Cancel' }).click();
  await full.close();

  const next = await tabs.openApp('/notes/n1');
  await expect(next.page.getByRole('button', { name: 'Add flashcard' })).toBeEnabled(slow);
  await next.page.waitForTimeout(500);
  await expect(front(next.page)).toHaveCount(0);
});

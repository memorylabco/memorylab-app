import { reviewDocument } from '@memorylab/core';

import { expect, test } from '../../storage/browser/fixtures';

const day = 86_400_000;

test('asks a note known well through its connection with the browser offline, and records it', async ({ context, tabs }) => {
  const tab = await tabs.openApp('/');
  await tab.holds();
  await tab.write('createNote', 'alice', 'spacing', { title: 'Spaced repetition', content: 'Reviews spread out over time.', tags: [], topicId: null });
  await tab.write('createNote', 'alice', 'curve', { title: 'Forgetting curve', content: 'Memory fades fast at first.', tags: [], topicId: null });
  await tab.write('updateDocument', 'alice', 'spacing', { reviewData: { nextReviewDate: new Date(Date.now() - day).toISOString() } });
  const { id: connectionId } = await tab.write('saveConnection', 'alice', {
    fromNoteId: 'curve',
    toNoteId: 'spacing',
    relation: 'causes',
    reason: 'Spacing reviews counters the forgetting the curve shows.',
    toQuestion: 'The forgetting curve: what technique does it lead to?',
  });
  for (const daysAgo of [3, 2])
    await tab.write('createDocument', reviewDocument('alice', 'spacing', 'Easy', new Date(Date.now() - daysAgo * day), { kind: 'recall' }));

  await context.setOffline(true);
  await tab.page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await tab.page.getByRole('link', { name: /^Revise/ }).click();
  await tab.page.getByRole('dialog', { name: 'Start revision' }).getByRole('button', { name: /^Start/ }).click();

  const card = tab.page.getByRole('article', { name: 'Relate' });
  await expect(card.getByText('Forgetting curve', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(card.getByText('The forgetting curve: what technique does it lead to?')).toBeVisible();
  await expect(card.getByText(/Spaced repetition/)).toHaveCount(0);
  await tab.page.getByRole('button', { name: /^Show answer/ }).click();
  await expect(card.getByText('Reviews spread out over time.')).toBeVisible();
  await expect(card.getByText('Spacing reviews counters the forgetting the curve shows.')).toBeVisible();
  await tab.page.getByRole('button', { name: /^Easy\b/ }).click();

  await expect(tab.page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
  const reviews = await tab.read('reviews', 'alice');
  expect(reviews.find((review) => review.noteId === 'spacing' && review.rating === 'Easy' && review.exercise === 'relate')).toMatchObject({
    connectionId,
  });
  await context.setOffline(false);
});

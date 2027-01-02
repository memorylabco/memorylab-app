import { localDate, reviewDocument, schedulingSettings } from '@memorylab/core';
import { createDocument, deleteDocument, saveConnection, saveRating, updateDocument } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { putCaretAtEnd } from '../test/caret';
import { revisionApp } from './test/revisionApp';

const day = 86_400_000;
const dueAgo = (days: number) => ({ nextReviewDate: new Date(Date.now() - days * day).toISOString() });

const progress = () => screen.findByText(/^\d+ of \d+$/);
const showsProgress = (text: string) => waitFor(() => expect(screen.getByText(/^\d+ of \d+$/)).toHaveTextContent(text));
const panel = () => screen.findByRole('dialog', { name: 'Edit note' });
const panelClosed = () => waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit note' })).not.toBeInTheDocument());
const card = () => screen.getByRole('article', { name: /^(Flashcard|Cloze|Note|Explain|Relate)$/ });
const rateButton = (rating: string) => screen.getByRole('button', { name: new RegExp(`^${rating}\\b`) });
const done = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: /^Done · back to card/ }));
// Saves wait for a pause in typing, so a check for one waits longer than Testing Library's default second.
const saved = { timeout: 4000 };

async function replaceText(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) {
  await user.clear(field);
  await user.type(field, text);
}

async function typeInNote(user: ReturnType<typeof userEvent.setup>, text: string) {
  const body = await within(await panel()).findByRole('textbox', { name: 'Note' });
  await user.click(body);
  putCaretAtEnd(body.lastElementChild ?? body);
  await user.keyboard(text);
}

function daysShown(rating: string): number {
  const text = rateButton(rating).textContent ?? '';
  if (text.includes('Tomorrow')) return 1;
  const days = /Next in (\d+) days/.exec(text);
  if (!days) throw new Error(`No gap in "${text}"`);
  return Number(days[1]);
}

function daysStored(reviewData: { nextReviewDate: string; lastReviewDate: string }) {
  const localDay = (iso: string) => Date.parse(localDate(new Date(iso))) / day;
  return localDay(reviewData.nextReviewDate) - localDay(reviewData.lastReviewDate);
}

afterEach(() => {
  localStorage.clear();
});

describe('the edit panel', () => {
  it('opens with E, takes the rating keys as text, and Esc returns to the same card, unrated', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const first = app.note({ title: 'First', reviewData: dueAgo(2) });
    const second = app.note({ title: 'Second', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${first},${second}`);
    await progress();

    await user.keyboard('e');
    const title = await within(await panel()).findByRole('textbox', { name: 'Title' });
    expect(title).toHaveValue('First');
    await user.click(title);
    await user.keyboard(' 1 2 3');
    expect(title).toHaveValue('First 1 2 3');
    await user.keyboard('{Escape}');

    await panelClosed();
    expect(screen.getByText(/^\d+ of \d+$/)).toHaveTextContent('1 of 2');
    expect(within(card()).getByText('First 1 2 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Show answer/ })).toBeInTheDocument();
    expect(app.stored(first)!.reviewData.repetitions).toBeUndefined();
    await user.keyboard(' 2');
    await showsProgress('2 of 2');
    expect(app.stored(`review-${first}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy' });
  });

  it('opens from Edit and from the card’s From note, and returns to the answer still shown', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Golgi apparatus', content: 'Packages proteins.' });
    app.open(`/revision/session?notes=${id}`);
    await progress();
    await user.click(screen.getByRole('button', { name: /^Show answer/ }));

    await user.click(screen.getByRole('button', { name: 'Edit note' }));
    await panel();
    await done(user);
    await panelClosed();
    expect(rateButton('Easy')).toBeInTheDocument();
    await user.click(within(card()).getByRole('button', { name: 'From note: Golgi apparatus' }));
    await panel();
    await done(user);

    await panelClosed();
    expect(within(card()).getByText('Packages proteins.')).toBeInTheDocument();
    expect(rateButton('Easy')).toBeInTheDocument();
    expect(app.stored(id)!.reviewData.repetitions).toBeUndefined();
  });

  it('opens from a button that comes before More options in the card’s focus order, before and after the answer shows', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note();
    app.open(`/revision/session?notes=${id}`);
    await progress();
    const tabsThroughCard = async () => {
      act(() => card().focus());
      await user.tab();
      expect(within(card()).getByRole('button', { name: 'Edit note' })).toHaveFocus();
      await user.tab();
      expect(within(card()).getByRole('button', { name: 'More options' })).toHaveFocus();
    };

    await tabsThroughCard();
    await user.click(screen.getByRole('button', { name: /^Show answer/ }));
    await tabsThroughCard();
  });

  it('puts the focus back on Edit after Done, and the keys still answer the card', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note();
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.click(screen.getByRole('button', { name: 'Edit note' }));
    await panel();
    await done(user);
    await panelClosed();
    await waitFor(() => expect(within(card()).getByRole('button', { name: 'Edit note' })).toHaveFocus());
    await user.keyboard(' 2');

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(app.stored(`review-${id}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy' });
  });

  it('edits only the note on a card asking the note on its own, though the note has a flashcard', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ flashcard: { front: 'What makes ATP?', back: 'Mitochondria' } });
    createDocument(app.db, reviewDocument(app.userId, id, 'Hard', new Date(Date.now() - day), { kind: 'flashcard' }));
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const edit = await panel();

    expect(await within(edit).findByRole('textbox', { name: 'Note' })).toBeInTheDocument();
    expect(within(edit).queryByRole('textbox', { name: 'Front' })).not.toBeInTheDocument();
    expect(within(edit).queryByText(/has no cards/)).not.toBeInTheDocument();
    expect(within(edit).getByText('This card asks for the note as written.')).toBeInTheDocument();
  });

  it('edits only the note on a card asking through a connection, and Done asks the same connection again', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Spaced repetition', flashcard: { front: 'What makes reviews stick?', back: 'Spacing' } });
    const neighbour = app.note({ title: 'Forgetting curve' });
    saveConnection(app.db, app.userId, { fromNoteId: neighbour, toNoteId: id, relation: 'causes' });
    for (const daysAgo of [2, 1])
      createDocument(app.db, reviewDocument(app.userId, id, 'Easy', new Date(Date.now() - daysAgo * day), { kind: 'flashcard' }));
    app.open(`/revision/session?notes=${id}`);
    await screen.findByRole('article', { name: 'Relate' });

    await user.keyboard('e');
    const edit = await panel();
    expect(await within(edit).findByRole('textbox', { name: 'Note' })).toBeInTheDocument();
    expect(within(edit).queryByRole('textbox', { name: 'Front' })).not.toBeInTheDocument();
    expect(within(edit).getByText('This card asks for the note as written.')).toBeInTheDocument();
    await done(user);
    await panelClosed();

    const relate = screen.getByRole('article', { name: 'Relate' });
    expect(within(relate).getByText('What does Forgetting curve lead to?')).toBeInTheDocument();
  });

  it('doesn’t open with E while you type in a field', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note();
    app.open(`/revision/session?notes=${id}`);
    await progress();
    const field = document.body.appendChild(document.createElement('input'));

    await user.click(field);
    await user.keyboard('e');

    expect(field).toHaveValue('e');
    expect(screen.queryByRole('dialog', { name: 'Edit note' })).not.toBeInTheDocument();
    field.remove();
  });
});

describe('the card after Done', () => {
  it('asks the note another way when its flashcard was removed elsewhere while the panel was open', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Mitochondria', content: 'Makes ATP.', flashcard: { front: 'What makes ATP?', back: 'Mitochondria' } });
    app.open(`/revision/session?notes=${id}`);
    await progress();
    expect(card()).toHaveAccessibleName('Flashcard');

    await user.keyboard('e');
    await panel();
    updateDocument(app.db, app.userId, id, { flashcard: null });
    await done(user);

    await panelClosed();
    expect(card()).toHaveAccessibleName('Note');
    await user.keyboard(' ');
    expect(within(card()).getByText('Makes ATP.')).toBeInTheDocument();
  });

  it('shows an edited flashcard, and stores it keeping its hint', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({
      title: 'Mitochondria',
      flashcard: { front: 'Why is the inner membrane folded?', back: 'For more surface area.', hint: 'Think about it.' },
    });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const edit = await panel();
    await replaceText(user, within(edit).getByRole('textbox', { name: 'Front' }), 'What are cristae for?');
    await replaceText(user, within(edit).getByRole('textbox', { name: 'Back' }), 'Surface area.');
    await done(user);

    await panelClosed();
    expect(within(card()).getByText('What are cristae for?')).toBeInTheDocument();
    await user.keyboard(' ');
    expect(within(card()).getByText('Surface area.')).toBeInTheDocument();
    expect(app.stored(id)!.flashcard).toEqual({ front: 'What are cristae for?', back: 'Surface area.', hint: 'Think about it.' });
  });

  it('shows an edited cloze’s blanks, and stores its answers', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Respiration', cloze: { text: 'The Krebs cycle runs in the {{matrix}}.' } });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const text = within(await panel()).getByRole('textbox', { name: 'Cloze text' });
    await user.clear(text);
    await user.click(text);
    await user.paste('The {{Krebs cycle}} runs in the {{matrix}}.');
    await done(user);

    await panelClosed();
    expect(within(card()).getByText('[2]')).toBeInTheDocument();
    await user.keyboard(' ');
    expect(within(card()).getByText('Krebs cycle')).toBeInTheDocument();
    expect(app.stored(id)!.cloze).toMatchObject({
      text: 'The {{Krebs cycle}} runs in the {{matrix}}.',
      answers: ['Krebs cycle', 'matrix'],
    });
  });

  it('shows the note’s edited text', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Golgi apparatus', content: 'Packages proteins.' });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    await typeInNote(user, ' Ships them in vesicles.');
    await done(user);

    await panelClosed();
    await user.keyboard(' ');
    expect(within(card()).getByText('Packages proteins. Ships them in vesicles.')).toBeInTheDocument();
    expect(app.stored(id)!.content).toBe('Packages proteins. Ships them in vesicles.');
  });

  it('shows the gaps from a rating saved elsewhere while the panel was open, and rates with them', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    await panel();
    saveRating(app.db, app.userId, id, 'Forgot', { kind: 'recall' }, schedulingSettings({}), new Date());
    await done(user);
    await panelClosed();
    await user.click(screen.getByRole('button', { name: /^Show answer/ }));
    const shown = daysShown('Easy');
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(app.stored(`review-${id}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy' });
    expect(daysStored(app.stored(id)!.reviewData)).toBe(shown);
  });
});

describe('Done with edits not yet saved', () => {
  it('waits for the note’s save before going back to the card', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Golgi' });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    await user.type(await within(await panel()).findByRole('textbox', { name: 'Title' }), ' apparatus');
    const release = app.hold();
    await done(user);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();
    expect(app.stored(id)!.title).toBe('Golgi');
    act(release);
    await panelClosed();
    expect(within(card()).getByText('Golgi apparatus')).toBeInTheDocument();
    expect(app.stored(id)!.title).toBe('Golgi apparatus');
  });

  it('takes no typing while Done waits, so what goes back to the card is what was saved', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Golgi', content: 'Packages proteins.', flashcard: { front: 'Why folded?', back: 'Surface area.' } });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const edit = await panel();
    const title = await within(edit).findByRole('textbox', { name: 'Title' });
    const front = within(edit).getByRole('textbox', { name: 'Front' });
    await user.type(title, ' apparatus');
    await user.type(front, ' Think');
    const release = app.hold();
    await done(user);
    await user.type(title, ' late');
    await user.type(front, ' late');
    await typeInNote(user, ' late');
    await user.click(within(edit).getByRole('button', { name: 'Heading' }));
    act(release);

    await panelClosed();
    expect(within(card()).getByText('Why folded? Think')).toBeInTheDocument();
    expect(app.stored(id)).toMatchObject({
      title: 'Golgi apparatus',
      content: 'Packages proteins.',
      flashcard: { front: 'Why folded? Think', back: 'Surface area.' },
    });
  });

  it('moves past a note deleted elsewhere while its card was being edited', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const first = app.note({ title: 'First', reviewData: dueAgo(2), flashcard: { front: 'Why folded?', back: 'Surface area.' } });
    const second = app.note({ title: 'Second', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${first},${second}`);
    await progress();

    await user.keyboard('e');
    await user.type(within(await panel()).getByRole('textbox', { name: 'Back' }), ' More ATP.');
    deleteDocument(app.db, app.userId, first);
    await done(user);

    await panelClosed();
    await showsProgress('1 of 1');
    expect(within(card()).getByText('Second')).toBeInTheDocument();
  });

  it('moves past a note deleted elsewhere while its card was left without a front', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const first = app.note({ title: 'First', reviewData: dueAgo(2), flashcard: { front: 'Why folded?', back: 'Surface area.' } });
    const second = app.note({ title: 'Second', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${first},${second}`);
    await progress();

    await user.keyboard('e');
    await user.clear(within(await panel()).getByRole('textbox', { name: 'Front' }));
    deleteDocument(app.db, app.userId, first);
    await done(user);

    await panelClosed();
    await showsProgress('1 of 1');
    expect(within(card()).getByText('Second')).toBeInTheDocument();
  });

  it('stays open when the note can’t be read again, saying so', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Golgi' });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const edit = await panel();
    await user.type(await within(edit).findByRole('textbox', { name: 'Title' }), ' apparatus');
    app.refuseReads('The database is closing');
    await done(user);

    expect(await within(edit).findByText('Memory Lab couldn’t open the card again. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();
    expect(app.stored(id)!.title).toBe('Golgi apparatus');
  });

  it('keeps a hint changed elsewhere while you edit the card', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ flashcard: { front: 'Why folded?', back: 'Surface area.', hint: 'Think.' } });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const front = within(await panel()).getByRole('textbox', { name: 'Front' });
    updateDocument(app.db, app.userId, id, { flashcard: { front: 'Why folded?', back: 'Surface area.', hint: 'Think of ATP.' } });
    await user.type(front, ' Really?');
    await done(user);

    await panelClosed();
    expect(app.stored(id)!.flashcard).toEqual({ front: 'Why folded? Really?', back: 'Surface area.', hint: 'Think of ATP.' });
  });

  it('stays open when the save fails, saying so, and goes back once Done saves it', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Golgi' });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const edit = await panel();
    await user.type(await within(edit).findByRole('textbox', { name: 'Title' }), ' apparatus');
    app.refuseNext('saveNoteText');
    await done(user);

    expect(await within(edit).findByText('Memory Lab couldn’t save this note. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();
    await done(user);
    await panelClosed();
    expect(within(card()).getByText('Golgi apparatus')).toBeInTheDocument();
    expect(app.stored(id)!.title).toBe('Golgi apparatus');
  });

  it('says when the card’s save as you type fails, and Done saves it', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ flashcard: { front: 'Why folded?', back: 'Surface area.' } });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const edit = await panel();
    app.refuseNext('saveCardFields');
    await user.type(within(edit).getByRole('textbox', { name: 'Back' }), ' More ATP.');

    expect(await within(edit).findByText('Memory Lab couldn’t save this card. Keep typing or press Done to try again.', {}, saved)).toBeInTheDocument();
    await done(user);
    await panelClosed();
    expect(app.stored(id)!.flashcard).toEqual({ front: 'Why folded?', back: 'Surface area. More ATP.' });
  });

  it('stays open with a flashcard missing its front, keeping the stored card', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const flashcard = { front: 'Why folded?', back: 'Surface area.' };
    const id = app.note({ flashcard });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const edit = await panel();
    await user.clear(within(edit).getByRole('textbox', { name: 'Front' }));
    await done(user);

    expect(await within(edit).findByText('A flashcard needs a front and a back.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();
    expect(app.stored(id)!.flashcard).toEqual(flashcard);
  });

  it('saves a card as you type, before Done', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ flashcard: { front: 'Why folded?', back: 'Surface area.' } });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    await user.type(within(await panel()).getByRole('textbox', { name: 'Back' }), ' More ATP.');

    await waitFor(() => expect(app.stored(id)!.flashcard).toEqual({ front: 'Why folded?', back: 'Surface area. More ATP.' }), saved);
    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();
  });
});

describe('the panel’s options', () => {
  it('archive the note, moving the session past it', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const first = app.note({ title: 'First', reviewData: dueAgo(2) });
    const second = app.note({ title: 'Second', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${first},${second}`);
    await progress();

    await user.keyboard('e');
    await user.click(within(await panel()).getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }));

    await panelClosed();
    await showsProgress('1 of 1');
    expect(within(card()).getByText('Second')).toBeInTheDocument();
    expect(app.stored(first)!.isArchived).toBe(true);
    expect(app.stored(first)!.reviewData.repetitions).toBeUndefined();
  });

  it('aren’t offered while Done waits for a save', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Golgi' });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const edit = await panel();
    await user.type(await within(edit).findByRole('textbox', { name: 'Title' }), ' apparatus');
    const release = app.hold();
    await done(user);
    await user.click(within(edit).getByRole('button', { name: 'Note options' }));
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(screen.queryByRole('menuitem', { name: 'Archive' })).not.toBeInTheDocument();
    act(release);
    await panelClosed();
    expect(within(card()).getByText('Golgi apparatus')).toBeInTheDocument();
    expect(app.stored(id)!.isArchived).toBe(false);
  });

  it('keep saving the card as you type when the delete fails', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ flashcard: { front: 'Why folded?', back: 'Surface area.' } });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.keyboard('e');
    const edit = await panel();
    await user.type(within(edit).getByRole('textbox', { name: 'Back' }), ' More ATP.');
    app.refuseNext('deleteDocument');
    await user.click(within(edit).getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await user.click(within(await screen.findByRole('alertdialog', { name: 'Delete this note?' })).getByRole('button', { name: 'Delete note' }));

    expect(await screen.findByText('Couldn’t delete the note. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(app.stored(id)!.flashcard).toEqual({ front: 'Why folded?', back: 'Surface area. More ATP.' }), saved);
    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();
  });

  it('delete the note once you confirm, moving the session past it', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const first = app.note({ title: 'First', reviewData: dueAgo(2) });
    const second = app.note({ title: 'Second', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${first},${second}`);
    await progress();

    await user.keyboard('e');
    await user.click(within(await panel()).getByRole('button', { name: 'Note options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete this note?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete note' }));

    await panelClosed();
    await showsProgress('1 of 1');
    expect(within(card()).getByText('Second')).toBeInTheDocument();
    expect(app.stored(first)).toBeUndefined();
  });
});

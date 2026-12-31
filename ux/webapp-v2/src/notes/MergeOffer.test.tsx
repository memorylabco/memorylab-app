import { connectionId } from '@memorylab/core';
import { deleteDocument, mergeNotes, saveConnection, updateDocument } from '@memorylab/storage';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { revisionApp } from '../revision/test/revisionApp';
import { putCaretAtEnd } from '../test/caret';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const offerId = connectionId('newer', 'older');

/** The older note and the newer note that repeats it, with the content API's offer to merge them. */
function mergeApp() {
  const app = revisionApp();
  app.note({
    id: 'older',
    title: 'Spaced repetition',
    content: 'Reviews spread out over time.',
    tags: ['memory'],
    flashcard: { front: 'What is spaced repetition?', back: 'Reviews spread out over time.' },
  });
  app.note({
    id: 'newer',
    title: 'Spacing effect',
    content: 'Spreading reviews out beats cramming.',
    tags: ['study'],
    cloze: { title: '', text: '{{Spreading}} reviews out beats cramming.' },
  });
  app.note({ id: 'other', title: 'Cramming', content: 'Packing reviews together.' });
  saveConnection(app.db, app.userId, {
    fromNoteId: 'newer',
    toNoteId: 'older',
    relation: 'sameIdea',
    reason: 'Both say spreading reviews out helps memory.',
    madeBy: 'ai',
    confidence: 0.95,
    state: 'toMerge',
  });
  return app;
}

const offer = () => screen.findByRole('group', { name: 'Merge with Spaced repetition?' });

const noteTitle = () => screen.findByRole('textbox', { name: 'Title' });

describe('a note that repeats an older note', () => {
  it.each(['autopilot', 'copilot'])('asks to merge with it under %s, with the reason, and merges nothing until asked', async (aiMode) => {
    const app = mergeApp();
    app.settings({ aiMode });
    app.open('/notes/newer');

    const asked = await offer();

    expect(asked).toHaveTextContent('Both say spreading reviews out helps memory.');
    expect(within(asked).getByRole('button', { name: 'Merge' })).toBeEnabled();
    expect(within(asked).getByRole('button', { name: 'Keep both' })).toBeEnabled();
    expect(app.stored('newer')).toMatchObject({ title: 'Spacing effect' });
  });

  it('is not asked about on the older note, nor on a note with no offer', async () => {
    const app = mergeApp();
    app.open('/notes/older');
    expect(await noteTitle()).toHaveValue('Spaced repetition');
    app.open('/notes/other');
    await screen.findAllByRole('textbox', { name: 'Title' });

    expect(screen.queryByRole('group', { name: /^Merge with/ })).not.toBeInTheDocument();
  });

  it('shows the older note as the merge will leave it, and merges once confirmed, opening that note', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    const { path } = app.open('/notes/newer');

    await user.click(within(await offer()).getByRole('button', { name: 'Merge' }));

    const dialog = await screen.findByRole('dialog', { name: 'Merge into Spaced repetition?' });
    const preview = within(dialog).getByRole('group', { name: 'Spaced repetition after the merge' });
    expect(preview).toHaveTextContent('Reviews spread out over time.');
    expect(preview).toHaveTextContent('Spacing effect');
    expect(preview).toHaveTextContent('Spreading reviews out beats cramming.');
    expect(preview).toHaveTextContent('#memory');
    expect(preview).toHaveTextContent('#study');
    expect(preview).toHaveTextContent('What is spaced repetition?');
    expect(preview).toHaveTextContent('Spreading reviews out beats cramming.');
    expect(app.stored('newer')).toBeDefined();

    await user.click(within(dialog).getByRole('button', { name: 'Merge notes' }));

    await waitFor(() => expect(path()).toBe('/notes/older'));
    await waitFor(async () => expect(await noteTitle()).toHaveValue('Spaced repetition'));
    expect(app.stored('newer')).toBeUndefined();
    expect(app.stored('older')).toMatchObject({
      content: 'Reviews spread out over time.\n\nSpacing effect\n\nSpreading reviews out beats cramming.',
      tags: ['memory', 'study'],
      cloze: { text: '{{Spreading}} reviews out beats cramming.' },
    });
  });

  it('is asked about on a note written here since it was created, once the offer arrives', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    const { path } = app.open('/notes/new');
    await user.type(await noteTitle(), 'Spacing again');
    await waitFor(() => expect(path()).toMatch(/^\/notes\/(?!new)/), { timeout: 4000 });
    const created = path().slice('/notes/'.length);

    await app.storage.write('saveConnection', app.userId, { fromNoteId: created, toNoteId: 'older', relation: 'sameIdea', madeBy: 'ai', state: 'toMerge' });

    expect(await offer()).toBeInTheDocument();
  });

  it('shows the merge again, saying so, when either note changes while it is shown', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    app.open('/notes/newer');
    await user.click(within(await offer()).getByRole('button', { name: 'Merge' }));
    const dialog = await screen.findByRole('dialog', { name: 'Merge into Spaced repetition?' });

    await app.storage.write('updateDocument', app.userId, 'older', { content: 'Reviews spread out, as edited elsewhere.' });

    await waitFor(() => expect(dialog).toHaveTextContent('These notes changed. The merge now reads as below.'));
    expect(dialog).toHaveTextContent('Reviews spread out, as edited elsewhere.');
    await user.click(within(dialog).getByRole('button', { name: 'Merge notes' }));
    await waitFor(() => expect(app.stored('older')?.content).toMatch(/^Reviews spread out, as edited elsewhere\./));
  });

  it('merges nothing it didn’t show, and shows the merge again instead', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    app.open('/notes/newer');
    await user.click(within(await offer()).getByRole('button', { name: 'Merge' }));
    const dialog = await screen.findByRole('dialog', { name: 'Merge into Spaced repetition?' });
    updateDocument(app.db, app.userId, 'older', { cloze: { title: '', text: 'Reviews are {{spread}} out.' } });

    await user.click(within(dialog).getByRole('button', { name: 'Merge notes' }));

    await waitFor(() => expect(dialog).toHaveTextContent('These notes changed. The merge now reads as below.'));
    expect(dialog).toHaveTextContent('Reviews are spread out.');
    expect(app.stored('newer')).toBeDefined();
  });

  it('closes the merge when the offer is answered elsewhere while it is shown', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    app.open('/notes/newer');
    await user.click(within(await offer()).getByRole('button', { name: 'Merge' }));
    await screen.findByRole('dialog');

    await app.storage.write('keepBothNotes', app.userId, offerId);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('group', { name: /^Merge with/ })).not.toBeInTheDocument();
  });

  it('keeps both notes when the merge is cancelled', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    app.open('/notes/newer');

    await user.click(within(await offer()).getByRole('button', { name: 'Merge' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await offer()).toBeInTheDocument();
    expect(app.stored('newer')).toBeDefined();
    expect(app.stored('older')).toMatchObject({ content: 'Reviews spread out over time.' });
  });

  it('merges what was just typed into it', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    app.open('/notes/newer');
    const body = await screen.findByRole('textbox', { name: 'Note' });
    await user.click(body);
    putCaretAtEnd(body.lastElementChild ?? body);
    await user.keyboard(' Every time.');

    await user.click(within(await offer()).getByRole('button', { name: 'Merge' }));
    const dialog = await screen.findByRole('dialog', { name: 'Merge into Spaced repetition?' });
    expect(dialog).toHaveTextContent('Spreading reviews out beats cramming. Every time.');
    await user.click(within(dialog).getByRole('button', { name: 'Merge notes' }));

    await waitFor(() => expect(app.stored('older')?.content).toContain('Spreading reviews out beats cramming. Every time.'));
  });

  it('is not merged when what was just typed into it can’t be saved', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    app.open('/notes/newer');
    const body = await screen.findByRole('textbox', { name: 'Note' });
    await user.click(body);
    putCaretAtEnd(body.lastElementChild ?? body);
    await user.keyboard(' Every time.');
    app.refuseNext('saveNoteText');

    await user.click(within(await offer()).getByRole('button', { name: 'Merge' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t save this note, so it can’t be merged yet. Try again.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(app.stored('newer')).toBeDefined();
  });

  it('connects the two as the same idea when both are kept', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    app.open('/notes/newer');

    await user.click(within(await offer()).getByRole('button', { name: 'Keep both' }));

    await waitFor(() => expect(screen.queryByRole('group', { name: /^Merge with/ })).not.toBeInTheDocument());
    const panel = await screen.findByRole('complementary', { name: 'Note details' });
    const connection = await within(await within(panel).findByRole('list', { name: 'Connections' })).findByRole('listitem');
    expect(connection).toHaveTextContent('Same idea');
    expect(connection).toHaveTextContent('Spaced repetition');
    expect(app.stored(offerId)).toMatchObject({ state: 'applied' });
  });

  it('says when the merge couldn’t be saved, and keeps both notes', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    const { path } = app.open('/notes/newer');
    app.refuseNext('mergeNotes');

    await user.click(within(await offer()).getByRole('button', { name: 'Merge' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Merge notes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t merge the notes. Try again.');
    expect(path()).toBe('/notes/newer');
    expect(app.stored('newer')).toBeDefined();
  });

  it('says when keeping both couldn’t be saved, and still asks', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    app.open('/notes/newer');
    app.refuseNext('keepBothNotes');

    await user.click(within(await offer()).getByRole('button', { name: 'Keep both' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t save that change. Try again.');
    expect(await offer()).toBeInTheDocument();
  });
});

describe('a note open here while it is merged elsewhere', () => {
  it('opens the note it was merged into', async () => {
    const app = mergeApp();
    const { path } = app.open('/notes/newer');
    expect(await noteTitle()).toHaveValue('Spacing effect');

    await app.storage.write('mergeNotes', app.userId, offerId);

    await waitFor(() => expect(path()).toBe('/notes/older'));
    await waitFor(async () => expect(await noteTitle()).toHaveValue('Spaced repetition'));
  });

  it('opens the note it was merged into after being created here', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    const { path } = app.open('/notes/new');
    await user.type(await noteTitle(), 'Spacing again');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'), { timeout: 4000 });
    const created = path().slice('/notes/'.length);
    await app.storage.write('saveConnection', app.userId, { fromNoteId: created, toNoteId: 'older', relation: 'sameIdea', madeBy: 'ai', state: 'toMerge' });

    await app.storage.write('mergeNotes', app.userId, connectionId(created, 'older'));

    await waitFor(() => expect(path()).toBe('/notes/older'));
  });

  it('stops taking edits and keeps on screen what it hadn’t saved, which the merge didn’t take', async () => {
    const user = userEvent.setup();
    const app = mergeApp();
    const { path } = app.open('/notes/newer');
    const body = await screen.findByRole('textbox', { name: 'Note' });
    await user.click(body);
    putCaretAtEnd(body.lastElementChild ?? body);
    await user.keyboard(' Unsaved words.');

    await app.storage.write('mergeNotes', app.userId, offerId);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This note was merged into Spaced repetition, without the changes you made here since. Copy what you need into it.',
    );
    expect(body).toHaveAttribute('contenteditable', 'false');
    expect(await noteTitle()).toHaveAttribute('readonly');
    expect(body).toHaveTextContent('Unsaved words.');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(path()).toBe('/notes/newer');
    expect(screen.getByRole('status')).toHaveTextContent('Not saved');
    const tools = screen.getByRole('toolbar', { name: 'Formatting' });
    for (const tool of within(tools).getAllByRole('button')) expect(tool).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Note options' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quiz me' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Open Spaced repetition' }));
    await waitFor(() => expect(path()).toBe('/notes/older'));
  });
});

describe('a note merged into another', () => {
  it('opens the note it was merged into', async () => {
    const app = mergeApp();
    mergeNotes(app.db, app.userId, offerId);
    const { path } = app.open('/notes/newer');

    await waitFor(() => expect(path()).toBe('/notes/older'));
    await waitFor(async () => expect(await noteTitle()).toHaveValue('Spaced repetition'));
  });

  it('says it was deleted once the note it was merged into is deleted too', async () => {
    const app = mergeApp();
    mergeNotes(app.db, app.userId, offerId);
    deleteDocument(app.db, app.userId, 'older');
    const { path } = app.open('/notes/newer');

    expect(await screen.findByRole('heading', { name: 'This note was deleted' })).toBeInTheDocument();
    expect(path()).toBe('/notes/newer');
  });
});

describe('a note that is gone, while a tab from before an update answers for storage', () => {
  // That tab's worker doesn't know the read that says what became of a note.
  function olderApp() {
    const app = mergeApp();
    const { read } = app.storage;
    app.storage.read = (name, ...args) =>
      name === 'noteState' ? Promise.reject(new Error('No storage function noteState')) : read(name, ...args);
    return app;
  }

  it('still opens the note it was merged into', async () => {
    const app = olderApp();
    mergeNotes(app.db, app.userId, offerId);
    const { path } = app.open('/notes/newer');

    await waitFor(() => expect(path()).toBe('/notes/older'));
  });

  it('says the note couldn’t be opened, not a blank page', async () => {
    const app = olderApp();
    deleteDocument(app.db, app.userId, 'newer');
    app.open('/notes/newer');

    expect(await screen.findByText('This note couldn’t be opened.')).toBeInTheDocument();
  });
});

import { buildRecallPrompt, buildRerankPrompt } from '@memorylab/core';
import { createDocument, createNote, deleteDocument, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, openApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';
import { fakeRelate } from './test/fakeRelate';

// Saves wait for a pause in typing.
const saved = { timeout: 4000 };

const related = {
  'Electron transport chain': 'uses the NADH the cycle makes',
  'Mitochondria — structure': 'the cycle runs in the matrix',
  'Krebs cycle': 'is the next stage',
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  closeApps();
  vi.restoreAllMocks();
});

function signedInId(firebase: FakeFirebase): string {
  let id = '';
  firebase.onUserChanged((user) => (id = user?.id ?? ''))();
  return id;
}

const respiration = 'Glycolysis splits glucose into two pyruvate, see [[n5|ATP yield per glucose]]. Each pyruvate feeds the';

// Notes written one after another, oldest first, so the newest is the one written last.
function seed(db: Database, userId: string) {
  let now = 1_700_000_000_000;
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
  createDocument(db, { id: 'd1', userId, contentType: 'deck', title: 'Cell Biology', customization: { color: '#FBA73B' } });
  const note = (id: string, title: string, content = '', topicId: string | null = 'd1') =>
    createNote(db, userId, id, { title, content, tags: [], topicId });
  note('n5', 'ATP yield per glucose', 'Counts ATP from each stage.', null);
  note('n2', 'Krebs cycle', 'Acetyl-CoA joins oxaloacetate. See [[n3|Electron transport chain]].');
  note('n3', 'Electron transport chain', 'NADH gives up electrons.');
  note('n4', 'Mitochondria — structure', 'The matrix holds the cycle.');
  note('n6', 'Krebs, archived', 'An old copy.');
  updateDocument(db, userId, 'n6', { isArchived: true });
  note('n7', 'Krebs, deleted', 'A deleted copy.');
  deleteDocument(db, userId, 'n7');
  note('n1', 'Cellular respiration and Krebs', respiration);
  clock.mockRestore();
}

function openNote() {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  const userId = signedInId(firebase);
  const { db, storage } = testStorage();
  seed(db, userId);
  const ai = fakeRelate(firebase, related);
  openApp('/notes/n1', firebase, storage);
  return { ai, note: (id: string) => getDocument(db, userId, id), userId, db };
}

const editor = () => screen.findByRole('textbox', { name: 'Note' });

async function typeInNote(text: string) {
  const user = userEvent.setup();
  const body = await editor();
  await user.click(body);
  // jsdom lays out no text, so the caret is put at the end of the note as a click there would.
  const selection = document.getSelection()!;
  selection.selectAllChildren(body.lastElementChild ?? body);
  selection.collapseToEnd();
  if (text) await user.keyboard(text);
  return user;
}

// user-event reads [ as the start of a key name, and [[ as one [.
const brackets = '[[[[';

const picker = () => screen.findByRole('listbox', { name: 'Link a note' });
const group = async (name: string) => within(await picker()).findByRole('group', { name });
const optionNames = (list: HTMLElement) => within(list).queryAllByRole('option').map((option) => option.getAttribute('aria-label'));
const highlighted = async () => within(await picker()).getByRole('option', { selected: true });

describe('the [[ link picker', () => {
  it('lists the notes whose titles match the text typed after [[, but not this note, nor archived or deleted ones', async () => {
    openNote();

    await typeInNote(` ${brackets}kreb`);

    const titles = await group('Title matches');
    expect(within(titles).getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringMatching(/^Krebs cycle.*Cell Biology/),
    ]);
  });

  it('narrows the list as typing goes on', async () => {
    openNote();

    const user = await typeInNote(` ${brackets}`);
    await group('Recent notes');
    await user.keyboard('mito');

    await waitFor(async () =>
      expect(within(await group('Title matches')).getAllByRole('option').map((option) => option.textContent)).toEqual([
        expect.stringMatching(/^Mitochondria — structure/),
      ]),
    );
  });

  it('links the highlighted note on Enter, saved as v1 writes a [[ link', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}kreb`);
    await group('Title matches');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration} [[n2|Krebs cycle]]`), saved);
    expect(screen.queryByRole('listbox', { name: 'Link a note' })).not.toBeInTheDocument();
  });

  it('moves the highlight with Down and Up, wrapping round, and links the one highlighted', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}c`);
    await group('Title matches');
    expect(await highlighted()).toHaveTextContent(/^Mitochondria — structure/);
    await user.keyboard('{ArrowDown}');
    expect(await highlighted()).toHaveTextContent(/^Electron transport chain/);
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(await highlighted()).toHaveTextContent(/^Create note “c”/);
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');

    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration} [[n3|Electron transport chain]]`), saved);
  });

  it('closes on Escape and leaves [[ and the text after it as typed', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}kreb`);
    await group('Title matches');
    await user.keyboard('{Escape}s');

    expect(screen.queryByRole('listbox', { name: 'Link a note' })).not.toBeInTheDocument();
    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration} [[krebs`), saved);
  });

  it('links a note chosen with a click', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}mito`);
    await user.click(within(await group('Title matches')).getByRole('option', { name: 'Mitochondria — structure' }));

    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration} [[n4|Mitochondria — structure]]`), saved);
  });

  it('suggests notes related by meaning, asking the relate presets with what the phone sends', async () => {
    const app = openNote();

    await typeInNote(` ${brackets}kreb`);

    const byMeaning = await group('Related by meaning');
    await waitFor(() =>
      expect(within(byMeaning).getAllByRole('option').map((option) => option.textContent)).toEqual([
        expect.stringMatching(/^Mitochondria — structure.*Cell Biology · the cycle runs in the matrix/),
        expect.stringMatching(/^Electron transport chain.*Cell Biology · uses the NADH the cycle makes/),
      ]),
    );

    // The note as written so far, the space typed before [[ included, with its links as their text.
    const content = `${respiration.replace('[[n5|ATP yield per glucose]]', 'ATP yield per glucose')} `;
    const anchor = [{ id: '', title: 'Cellular respiration and Krebs', content }];
    // Every other note, newest first.
    const pool = [
      { id: 'n4', title: 'Mitochondria — structure' },
      { id: 'n3', title: 'Electron transport chain' },
      { id: 'n2', title: 'Krebs cycle' },
      { id: 'n5', title: 'ATP yield per glucose' },
    ];
    const survivors = [
      { id: 'n4', title: 'Mitochondria — structure', content: 'The matrix holds the cycle.' },
      { id: 'n3', title: 'Electron transport chain', content: 'NADH gives up electrons.' },
      { id: 'n2', title: 'Krebs cycle', content: 'Acetyl-CoA joins oxaloacetate. See Electron transport chain.' },
    ];
    expect(app.ai.sent).toEqual([
      { preset: 'relate-recall', messages: [{ role: 'user', content: buildRecallPrompt(anchor, pool) }] },
      { preset: 'relate-rerank', messages: [{ role: 'user', content: buildRerankPrompt(anchor, survivors) }] },
    ]);
    expect(app.ai.urls.every((url) => url.endsWith('/api/ai/completion'))).toBe(true);
  });

  it('links a note related by meaning', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}kreb`);
    const byMeaning = await group('Related by meaning');
    await user.click(await within(byMeaning).findByRole('option', { name: 'Electron transport chain' }));

    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration} [[n3|Electron transport chain]]`), saved);
  });

  it('asks the AI nothing while offline, says so, and still finds notes by title', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const app = openNote();

    await typeInNote(` ${brackets}kreb`);

    expect(await screen.findByText(/You’re offline, so AI suggestions are paused/)).toBeInTheDocument();
    expect(optionNames(await group('Title matches'))).toEqual(['Krebs cycle']);
    expect(app.ai.urls).toEqual([]);
  });

  it('still finds notes by title when the AI fails', async () => {
    const app = openNote();
    app.ai.fail = 500;

    await typeInNote(` ${brackets}kreb`);

    await waitFor(() => expect(app.ai.sent).toHaveLength(1));
    expect(optionNames(await group('Title matches'))).toEqual(['Krebs cycle']);
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Related by meaning' })).not.toBeInTheDocument());
  });

  it('creates a note named as typed and links to it', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}Citric acid`);
    await user.click(within(await picker()).getByRole('option', { name: 'Create note “Citric acid”' }));

    await waitFor(() => expect(app.note('n1')?.content).toMatch(/ \[\[([^|\]]+)\|Citric acid\]\]$/), saved);
    const id = /\[\[([^|\]]+)\|Citric acid\]\]$/.exec(app.note('n1')!.content as string)![1]!;
    expect(app.note(id)).toMatchObject({ title: 'Citric acid', contentType: 'note' });
  });

  it('says which note it linked, and Undo puts back what was typed', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}kreb`);
    await group('Title matches');
    await user.keyboard('{Enter}');
    expect(await screen.findByText((_, element) => element?.textContent === 'Linked to Krebs cycle')).toBeInTheDocument();
    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration} [[n2|Krebs cycle]]`), saved);
    await user.click(screen.getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration} [[kreb`), saved);
  });

  it('leaves an older link to the same note alone on Undo once the link it made is gone', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}atp`);
    await group('Title matches');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration} [[n5|ATP yield per glucose]]`), saved);
    // The editor's own undo takes the link and the typing before it.
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(app.note('n1')?.content).toBe(respiration), saved);
    await user.click(screen.getByRole('button', { name: 'Undo' }));

    // Long enough for a change to have been saved.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(app.note('n1')?.content).toBe(respiration);
  });

  it('takes back a note it created on Undo, with the link', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}Citric acid`);
    await user.click(within(await picker()).getByRole('option', { name: 'Create note “Citric acid”' }));
    await waitFor(() => expect(app.note('n1')?.content).toMatch(/\|Citric acid\]\]$/), saved);
    const id = /\[\[([^|\]]+)\|Citric acid\]\]$/.exec(app.note('n1')!.content as string)![1]!;
    await waitFor(() => expect(app.note(id)).toBeDefined());
    await user.click(screen.getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration} [[Citric acid`), saved);
    await waitFor(() => expect(app.note(id)).toBeUndefined());
  });

  it('keeps a note it created when Undo comes after leaving the note that links to it', async () => {
    const app = openNote();

    const user = await typeInNote(` ${brackets}Citric acid`);
    await user.click(within(await picker()).getByRole('option', { name: 'Create note “Citric acid”' }));
    await waitFor(() => expect(app.note('n1')?.content).toMatch(/\|Citric acid\]\]$/), saved);
    const id = /\[\[([^|\]]+)\|Citric acid\]\]$/.exec(app.note('n1')!.content as string)![1]!;
    await waitFor(() => expect(app.note(id)).toBeDefined());
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: /^All notes/ }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));

    // Long enough for a delete to have been written.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(app.note(id)).toMatchObject({ title: 'Citric acid' });
    expect(app.note('n1')?.content).toMatch(/\[\[[^|\]]+\|Citric acid\]\]$/);
  });

  it("opens from the toolbar's Link a note", async () => {
    const app = openNote();
    const user = await typeInNote('');

    await user.click(screen.getByRole('button', { name: 'Link a note' }));
    // The editor takes the focus back a frame after the click.
    await group('Recent notes');
    await user.keyboard('atp');
    await group('Title matches');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(app.note('n1')?.content).toBe(`${respiration}[[n5|ATP yield per glucose]]`), saved);
  });
});

describe('a link picked for a new note', () => {
  it('never suggests the new note itself', async () => {
    const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
    const userId = signedInId(firebase);
    const { db, storage } = testStorage();
    seed(db, userId);
    fakeRelate(firebase, related);
    openApp('/notes/new', firebase, storage);
    const user = userEvent.setup();

    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Krebs in brief');
    await user.click(await editor());
    await user.keyboard(`${brackets}krebs`);

    expect(optionNames(await group('Title matches'))).toEqual(['Krebs cycle', 'Cellular respiration and Krebs']);
  });
});

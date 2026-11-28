import { deleteDocument } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revisionApp } from '../revision/test/revisionApp';
import { fakeAi, type Model } from './test/fakeCaptureSuggest';

type User = ReturnType<typeof userEvent.setup>;

// Typing runs on faked timers, so a test says how long the user stops for.
const typingGap = 400;
const aPause = 3000;

const SUGGESTED = 'Suggested · click to change';

const pause = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function details() {
  const panel = await screen.findByRole('complementary', { name: 'Note details' });
  await within(panel).findByRole('heading', { name: 'Details' });
  return panel;
}

async function typeInNote(user: User, text: string) {
  const body = await screen.findByRole('textbox', { name: 'Note' });
  await user.click(body);
  // jsdom lays out no text, so the caret is put at the end of the note as a click there would.
  const selection = document.getSelection()!;
  selection.selectAllChildren(body.lastElementChild ?? body);
  selection.collapseToEnd();
  await user.keyboard(text);
}

async function writeNote(user: User, title = 'Mitochondria', body = 'Mitochondria have two membranes and cristae.') {
  await user.type(await screen.findByRole('textbox', { name: 'Title' }), title);
  await typeInNote(user, body);
}

const linkButtons = (panel: HTMLElement) => within(panel).queryAllByRole('button', { name: /^Link / });

const capture = (ai: ReturnType<typeof fakeAi>, kind: 'flashcard' | 'cloze' | null) => ai.sent.filter((sent) => sent.kind === kind);

const recalls = (ai: ReturnType<typeof fakeAi>) => ai.relate.filter((sent) => sent.preset === 'relate-recall');

/**
 * Two decks and an archived one, tags on another note, and notes the model relates to whatever it is sent: every
 * candidate it is shown.
 */
function seed(model: Model = {}) {
  const app = revisionApp();
  const cells = app.deck('Cell Biology');
  const genetics = app.deck('Genetics');
  app.deck('Shelved', { isArchived: true });
  app.note({ title: 'Tagged', content: 'Has the tags.', tags: ['membranes', 'energy', 'organelles'] });
  const krebs = app.note({ title: 'Krebs cycle', content: 'Runs in the matrix.' });
  app.note({ title: 'Electron transport chain', content: 'Sits on the inner membrane.' });
  app.note({ title: 'Glycolysis', content: 'Happens in the cytoplasm.' });
  app.note({ title: 'Archived note', isArchived: true });
  const deleted = app.note({ title: 'Deleted note' });
  deleteDocument(app.db, app.userId, deleted);
  const ai = fakeAi(app.firebase, {
    deck: () => cells,
    tags: () => ['membranes', 'energy'],
    related: (candidates) => candidates,
    ...model,
  });
  const newNote = () => {
    const opened = app.open('/notes/new');
    return { ...opened, id: () => opened.router.state.location.pathname.split('/').pop()! };
  };
  return { app, ai, cells, genetics, krebs, newNote };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

describe('a new note', () => {
  it('is sent after a pause in typing, and gets a deck, tags and up to 3 related notes from your own', async () => {
    const user = setup();
    const { ai, cells, genetics, newNote } = seed();
    newNote();

    await writeNote(user);
    expect(ai.sent).toEqual([]);
    expect(ai.relate).toEqual([]);
    await pause(aPause);

    const panel = await details();
    expect(await within(panel).findByRole('button', { name: 'Deck: Cell Biology, suggested' })).toBeInTheDocument();
    expect(within(panel).getByText(SUGGESTED)).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Suggested tag membranes' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Suggested tag energy' })).toBeInTheDocument();
    await waitFor(() => expect(linkButtons(panel)).toHaveLength(3));
    expect(within(panel).getByText('Dashed items are AI suggestions. Click one to add it.')).toBeInTheDocument();

    expect(capture(ai, null)).toHaveLength(1);
    const [sent] = capture(ai, null);
    expect(sent).toMatchObject({ title: 'Mitochondria', content: 'Mitochondria have two membranes and cristae.' });
    expect(sent!.decks.map((deck) => deck.id).sort()).toEqual([cells, genetics].sort());
    expect(sent!.tags.sort()).toEqual(['energy', 'membranes', 'organelles']);
    const pool = recalls(ai)[0]!.prompt.slice(recalls(ai)[0]!.prompt.indexOf('Candidate notes'));
    expect(pool).toContain('Krebs cycle');
    for (const left of ['Mitochondria', 'Deleted note', 'Archived note']) expect(pool).not.toContain(left);
    for (const link of linkButtons(panel)) expect(link).not.toHaveAccessibleName(/Mitochondria|Deleted|Archived/);
  });

  it('saves none of the suggestions until each is clicked', async () => {
    const user = setup();
    // Fewer than the panel shows, so both are offered however the notes' ages rank them.
    const related = ['Krebs cycle', 'Glycolysis'];
    const { app, cells, krebs, newNote } = seed({ related: (candidates) => candidates.filter((title) => related.includes(title)) });
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    await within(panel).findByRole('button', { name: 'Link Krebs cycle' });
    await pause(aPause);
    expect(app.stored(id())).toMatchObject({ topicId: null, tags: [], content: 'Mitochondria have two membranes and cristae.' });

    await user.click(within(panel).getByRole('button', { name: 'Suggested tag energy' }));
    await waitFor(() => expect(app.stored(id())?.tags).toEqual(['energy']));
    expect(within(panel).getByRole('button', { name: 'Suggested tag membranes' })).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Link Krebs cycle' }));
    await pause(aPause);
    await waitFor(() => expect(app.stored(id())?.content).toBe(`Mitochondria have two membranes and cristae. [[${krebs}|Krebs cycle]]`));
    expect(within(panel).getByRole('link', { name: 'Krebs cycle' })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Link Krebs cycle' })).toBeNull();
    expect(app.stored(id())?.topicId).toBeNull();

    await user.click(within(panel).getByRole('button', { name: 'Deck: Cell Biology, suggested' }));
    await waitFor(() => expect(app.stored(id())?.topicId).toBe(cells));
    expect(app.stored(id())?.tags).toEqual(['energy']);
  });

  it('asks once while you type, and again only once the note has changed substantially', async () => {
    const user = setup();
    const { ai, newNote } = seed();
    newNote();

    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Mitochondria');
    const sentence = 'The inner membrane folds into cristae to hold more ATP synthase';
    for (const word of sentence.split(' ')) {
      await typeInNote(user, `${word} `);
      await pause(typingGap);
    }
    await pause(aPause);
    await screen.findByRole('button', { name: 'Deck: Cell Biology, suggested' });
    expect(capture(ai, null)).toHaveLength(1);
    expect(recalls(ai)).toHaveLength(1);

    await typeInNote(user, 'too.');
    await pause(aPause);
    expect(capture(ai, null)).toHaveLength(1);
    expect(recalls(ai)).toHaveLength(1);

    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
    await pause(aPause);
    await waitFor(() => expect(capture(ai, null)).toHaveLength(2));
    expect(recalls(ai)).toHaveLength(2);
  }, 15_000);

  it('keeps the deck and tags you chose before the reply came', async () => {
    const user = setup();
    const { app, ai, genetics, newNote } = seed({ tags: () => ['membranes', 'organelles'] });
    const release = ai.hold();
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(capture(ai, null)).toHaveLength(1));
    const panel = await details();
    await user.click(within(panel).getByRole('button', { name: 'Deck: Ungrouped' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Deck' })).getByRole('option', { name: 'Genetics' }));
    await user.click(within(panel).getByRole('button', { name: 'Add tag' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Add tag' })).getByRole('option', { name: 'organelles' }));
    await user.keyboard('{Escape}');
    release();
    await pause(aPause);

    expect(within(panel).getByRole('button', { name: 'Deck: Genetics' })).toBeInTheDocument();
    expect(within(panel).queryByText(SUGGESTED)).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Suggested tag organelles' })).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Suggested tag membranes' })).toBeInTheDocument();
    expect(app.stored(id())).toMatchObject({ topicId: genetics, tags: ['organelles'] });
  });

  it('shows nothing from a reply about text you have since rewritten', async () => {
    const user = setup();
    // Only the first text gets suggestions, so any shown came from the reply about it.
    const rewritten = (text: string) => text.includes('Photosynthesis');
    const { ai, cells, newNote } = seed({
      deck: (note) => (rewritten(note.content) ? null : cells),
      tags: (note) => (rewritten(note.content) ? [] : ['membranes']),
      related: (candidates, prompt) => (rewritten(prompt) ? [] : candidates),
    });
    const releaseCapture = ai.hold();
    const releaseRelate = ai.holdRelate();
    newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(recalls(ai)).toHaveLength(1));
    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
    releaseCapture();
    releaseRelate();
    await pause(typingGap);

    const panel = await details();
    expect(within(panel).queryByText(SUGGESTED)).toBeNull();
    expect(within(panel).queryAllByRole('button', { name: /^Suggested tag/ })).toEqual([]);
    expect(linkButtons(panel)).toEqual([]);
  });

  it('shows no suggestions when the AI fails, and the deck can still be picked', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = seed();
    ai.fail = 502;
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(recalls(ai)).toHaveLength(1));
    const panel = await details();
    await user.click(within(panel).getByRole('button', { name: 'Deck: Ungrouped' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Deck' })).getByRole('option', { name: 'Cell Biology' }));

    await waitFor(() => expect(app.stored(id())?.topicId).toBe(cells));
    expect(within(panel).queryByText(SUGGESTED)).toBeNull();
    expect(linkButtons(panel)).toEqual([]);
  });
});

describe('an existing note', () => {
  it('gets no deck, tag or link suggestions however much you type', async () => {
    const user = setup();
    const { app, ai } = seed();
    app.note({ id: 'n1', title: 'Mitochondria', content: 'Mitochondria have two membranes.' });
    app.open('/notes/n1');

    await typeInNote(user, ' The inner membrane folds into cristae to hold more ATP synthase.');
    await pause(aPause);
    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast.');
    await pause(aPause);

    const panel = await details();
    expect(ai.sent).toEqual([]);
    expect(ai.relate).toEqual([]);
    expect(within(panel).getByRole('button', { name: 'Deck: Ungrouped' })).toBeInTheDocument();
    expect(within(panel).queryByText(SUGGESTED)).toBeNull();
  });
});

describe('offline', () => {
  it('asks nothing, nor for that note once back online', async () => {
    const user = setup();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { ai, newNote } = seed();
    newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    expect(within(panel).getByText(/AI suggestions are paused/)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    expect(within(panel).queryByRole('button', { name: 'Redraft' })).toBeNull();
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));

    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(within(panel).queryByText(/AI suggestions are paused/)).toBeNull());
    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast.');
    await pause(aPause);
    await user.click(within(panel).getByRole('button', { name: 'Add cloze' }));
    await pause(aPause);

    expect(within(panel).queryByRole('button', { name: 'Redraft' })).toBeNull();
    expect(within(panel).queryByText(SUGGESTED)).toBeNull();
    expect(ai.sent).toEqual([]);
    expect(ai.relate).toEqual([]);
  });

  it('drops a reply on its way when the connection goes, even once it is back', async () => {
    const user = setup();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const { ai, newNote } = seed();
    const release = ai.hold();
    newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(capture(ai, null)).toHaveLength(1));
    online.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    release();
    await pause(aPause);

    const panel = await details();
    expect(within(panel).queryByText(SUGGESTED)).toBeNull();
    expect(capture(ai, null)).toHaveLength(1);
  });
});

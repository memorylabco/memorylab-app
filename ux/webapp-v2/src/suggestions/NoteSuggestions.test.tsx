import { deleteDocument, removeTag, type RelatedNotesQuery } from '@memorylab/storage';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revisionApp } from '../revision/test/revisionApp';
import { putCaretAtEnd } from '../test/caret';
import { fakeAi, type Model } from './test/fakeCaptureSuggest';

type User = ReturnType<typeof userEvent.setup>;
type App = ReturnType<typeof revisionApp>;

// Typing runs on faked timers, so a test says how long the user stops for.
const typingGap = 400;
const aPause = 3000;

const askedDeck = (deck: string) => `Add to ${deck}?`;
const askedTag = (tag: string) => `Tag it #${tag}?`;
const askedNewTag = (tag: string) => `Tag it #${tag}, a new tag?`;

/** The suggestions the panel asks about, each with Add and Not now. */
const asked = (panel: HTMLElement) =>
  within(panel)
    .queryAllByRole('group', { name: /^(Add to .*|Tag it #.*)\?$/ })
    .map((group) => group.getAttribute('aria-label'));

const answer = async (user: User, panel: HTMLElement, question: string, button: 'Add' | 'Not now') =>
  user.click(within(await within(panel).findByRole('group', { name: question })).getByRole('button', { name: button }));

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
  putCaretAtEnd(body.lastElementChild ?? body);
  await user.keyboard(text);
}

async function writeNote(user: User, title = 'Mitochondria', body = 'Mitochondria have two membranes and cristae.') {
  await user.type(await screen.findByRole('textbox', { name: 'Title' }), title);
  await typeInNote(user, body);
}

const linkButtons = (panel: HTMLElement) => within(panel).queryAllByRole('button', { name: /^Link / });

/**
 * Two decks and an archived one, tags on another note, and notes the vector search finds nearest to whatever it is
 * sent, `findsAny` one: every note on the server, the one asked about, archived and deleted ones too.
 */
function seed(
  model: Model = {},
  findsAny: (query: RelatedNotesQuery) => boolean = () => true,
  mode: 'autopilot' | 'copilot' = 'copilot',
) {
  const app = revisionApp();
  app.settings({ aiMode: mode });
  const cells = app.deck('Cell Biology');
  const genetics = app.deck('Genetics');
  app.deck('Shelved', { isArchived: true });
  const tagged = app.note({ title: 'Tagged', content: 'Has the tags.', tags: ['membranes', 'energy', 'organelles'] });
  const krebs = app.note({ title: 'Krebs cycle', content: 'Runs in the matrix.' });
  const chain = app.note({ title: 'Electron transport chain', content: 'Sits on the inner membrane.' });
  const glycolysis = app.note({ title: 'Glycolysis', content: 'Happens in the cytoplasm.' });
  const archived = app.note({ title: 'Archived note', isArchived: true });
  const deleted = app.note({ title: 'Deleted note' });
  deleteDocument(app.db, app.userId, deleted);
  const ai = fakeAi(app.firebase, {
    deck: () => cells,
    tags: () => ['membranes', 'energy'],
    related: (query) => (findsAny(query) ? [query.noteId!, archived, deleted, 'gone', tagged, krebs, chain, glycolysis] : []),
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

describe('a new note under Copilot', () => {
  it('is sent after a pause in typing, asking for no card, and asks about a deck and each tag, and gets up to 3 related notes from your own', async () => {
    const user = setup();
    const { app, ai, cells, genetics, newNote } = seed();
    const { id } = newNote();

    await writeNote(user);
    expect(ai.sent).toEqual([]);
    expect(ai.related).toEqual([]);
    await pause(aPause);

    const panel = await details();
    await within(panel).findByRole('group', { name: askedDeck('Cell Biology') });
    expect(asked(panel)).toEqual([askedDeck('Cell Biology'), askedTag('membranes'), askedTag('energy')]);
    expect(within(panel).getByRole('button', { name: 'Deck: Ungrouped' })).toBeInTheDocument();
    await waitFor(() =>
      expect(linkButtons(panel).map((link) => link.getAttribute('aria-label'))).toEqual([
        'Link Tagged',
        'Link Krebs cycle',
        'Link Electron transport chain',
      ]),
    );
    expect(within(panel).getByText('Dashed items are AI suggestions. Click one to add it.')).toBeInTheDocument();

    expect(ai.sent).toHaveLength(1);
    const [sent] = ai.sent;
    expect(sent).toMatchObject({ noteId: id(), title: 'Mitochondria', content: 'Mitochondria have two membranes and cristae.' });
    expect(sent).not.toHaveProperty('kind');
    expect(sent!.decks.map((deck) => deck.id).sort()).toEqual([cells, genetics].sort());
    expect(sent!.tags.sort()).toEqual(['energy', 'membranes', 'organelles']);
    expect(ai.related).toEqual([
      { noteId: id(), title: 'Mitochondria', content: 'Mitochondria have two membranes and cristae.', exclude: [], userId: app.userId },
    ]);
  });

  it('saves none of the suggestions until each is added', async () => {
    const user = setup();
    const { app, cells, krebs, newNote } = seed();
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    await within(panel).findByRole('button', { name: 'Link Krebs cycle' });
    await pause(aPause);
    expect(app.stored(id())).toMatchObject({ topicId: null, tags: [], content: 'Mitochondria have two membranes and cristae.' });

    await answer(user, panel, askedTag('energy'), 'Add');
    await waitFor(() => expect(app.stored(id())?.tags).toEqual(['energy']));
    expect(within(panel).getByRole('button', { name: 'Remove tag energy' })).toBeInTheDocument();
    expect(asked(panel)).toEqual([askedDeck('Cell Biology'), askedTag('membranes')]);

    await user.click(within(panel).getByRole('button', { name: 'Link Krebs cycle' }));
    await pause(aPause);
    await waitFor(() => expect(app.stored(id())?.content).toBe(`Mitochondria have two membranes and cristae. [[${krebs}|Krebs cycle]]`));
    expect(within(panel).getByRole('link', { name: 'Krebs cycle' })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Link Krebs cycle' })).toBeNull();
    expect(app.stored(id())?.topicId).toBeNull();

    await answer(user, panel, askedDeck('Cell Biology'), 'Add');
    await waitFor(() => expect(app.stored(id())?.topicId).toBe(cells));
    expect(within(panel).getByRole('button', { name: 'Deck: Cell Biology' })).toBeInTheDocument();
    expect(asked(panel)).toEqual([askedTag('membranes')]);
    expect(app.stored(id())?.tags).toEqual(['energy']);
  });

  it('saves nothing you say Not now to, and asks about it no more as the note changes', async () => {
    const user = setup();
    const { app, ai, newNote } = seed();
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    await answer(user, panel, askedDeck('Cell Biology'), 'Not now');
    await answer(user, panel, askedTag('membranes'), 'Not now');
    expect(asked(panel)).toEqual([askedTag('energy')]);

    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(2));
    await pause(typingGap);

    expect(asked(panel)).toEqual([askedTag('energy')]);
    expect(within(panel).getByRole('button', { name: 'Deck: Ungrouped' })).toBeInTheDocument();
    expect(app.stored(id())).toMatchObject({ topicId: null, tags: [] });
  }, 15_000);

  it('asks again about a deck or tag whose Add failed to save, and saves it when Add is clicked again', async () => {
    const user = setup();
    const { app, cells, newNote } = seed();
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    app.refuseNext('updateDocument');
    await answer(user, panel, askedDeck('Cell Biology'), 'Add');
    await within(panel).findByRole('alert');
    app.refuseNext('updateDocument');
    await answer(user, panel, askedTag('energy'), 'Add');

    await waitFor(() => expect(asked(panel)).toEqual([askedDeck('Cell Biology'), askedTag('membranes'), askedTag('energy')]));
    expect(app.stored(id())).toMatchObject({ topicId: null, tags: [] });

    await answer(user, panel, askedDeck('Cell Biology'), 'Add');
    await answer(user, panel, askedTag('energy'), 'Add');
    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: cells, tags: ['energy'] }));
    expect(asked(panel)).toEqual([askedTag('membranes')]);
  });

  it('stops asking about the deck once you pick one, and about a tag once you add it yourself', async () => {
    const user = setup();
    const { app, genetics, newNote } = seed();
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    await within(panel).findByRole('group', { name: askedDeck('Cell Biology') });
    await user.click(within(panel).getByRole('button', { name: 'Deck: Ungrouped' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Deck' })).getByRole('option', { name: 'Genetics' }));
    await user.click(within(panel).getByRole('button', { name: 'Add tag' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Add tag' })).getByRole('option', { name: 'membranes' }));

    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: genetics, tags: ['membranes'] }));
    expect(asked(panel)).toEqual([askedTag('energy')]);
  });

  it('asks for notes related to it but those it links to, and suggests none it links to', async () => {
    const user = setup();
    const { ai, krebs, newNote } = seed();
    newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    await user.click(await within(panel).findByRole('button', { name: 'Link Krebs cycle' }));
    await typeInNote(user, ' Chloroplasts make sugar.');
    await pause(aPause);

    await waitFor(() => expect(ai.related).toHaveLength(2));
    expect(ai.related[1]!.exclude).toEqual([krebs]);
    await waitFor(() =>
      expect(linkButtons(panel).map((link) => link.getAttribute('aria-label'))).toEqual([
        'Link Tagged',
        'Link Electron transport chain',
        'Link Glycolysis',
      ]),
    );
  }, 15_000);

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
    await screen.findByRole('group', { name: askedDeck('Cell Biology') });
    expect(ai.sent).toHaveLength(1);
    expect(ai.related).toHaveLength(1);

    await typeInNote(user, 'too.');
    await pause(aPause);
    expect(ai.sent).toHaveLength(1);
    expect(ai.related).toHaveLength(1);

    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(2));
    expect(ai.related).toHaveLength(2);
  }, 15_000);

  it('keeps the deck and tags you chose before the reply came', async () => {
    const user = setup();
    const { app, ai, genetics, newNote } = seed({ tags: () => ['membranes', 'organelles'] });
    const release = ai.hold();
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
    const panel = await details();
    await user.click(within(panel).getByRole('button', { name: 'Deck: Ungrouped' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Deck' })).getByRole('option', { name: 'Genetics' }));
    await user.click(within(panel).getByRole('button', { name: 'Add tag' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Add tag' })).getByRole('option', { name: 'organelles' }));
    await user.keyboard('{Escape}');
    release();
    await pause(aPause);

    expect(within(panel).getByRole('button', { name: 'Deck: Genetics' })).toBeInTheDocument();
    expect(asked(panel)).toEqual([askedTag('membranes')]);
    expect(app.stored(id())).toMatchObject({ topicId: genetics, tags: ['organelles'] });
  });

  it('shows nothing from a reply about text you have since rewritten', async () => {
    const user = setup();
    // Only the first text gets suggestions, so any shown came from the reply about it.
    const rewritten = (text: string) => text.includes('Photosynthesis');
    const { ai, cells, newNote } = seed(
      {
        deck: (note) => (rewritten(note.content) ? null : cells),
        tags: (note) => (rewritten(note.content) ? [] : ['membranes']),
      },
      ({ content = '' }) => !rewritten(content),
    );
    const releaseCapture = ai.hold();
    const releaseRelate = ai.holdRelated();
    newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.related).toHaveLength(1));
    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
    releaseCapture();
    releaseRelate();
    await pause(typingGap);

    const panel = await details();
    expect(asked(panel)).toEqual([]);
    expect(linkButtons(panel)).toEqual([]);
  });

  it('shows no suggestions when the AI fails, and the deck can still be picked', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = seed();
    ai.fail = 502;
    ai.failRelated = 502;
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.related).toHaveLength(1));
    const panel = await details();
    await user.click(within(panel).getByRole('button', { name: 'Deck: Ungrouped' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Deck' })).getByRole('option', { name: 'Cell Biology' }));

    await waitFor(() => expect(app.stored(id())?.topicId).toBe(cells));
    expect(asked(panel)).toEqual([]);
    expect(linkButtons(panel)).toEqual([]);
  });

  it('drops the related notes it showed once asking about the rewritten note fails, and keeps the deck', async () => {
    const user = setup();
    const { ai, newNote } = seed();
    newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    await waitFor(() => expect(linkButtons(panel)).toHaveLength(3));
    ai.failRelated = 500;
    await typeInNote(user, ' Chloroplasts make sugar.');
    await pause(aPause);

    await waitFor(() => expect(ai.related).toHaveLength(2));
    await waitFor(() => expect(linkButtons(panel)).toEqual([]));
    expect(asked(panel)).toContain(askedDeck('Cell Biology'));
  }, 15_000);

  it('stops suggesting a related note archived or deleted after it was suggested', async () => {
    const user = setup();
    const { app, krebs, newNote } = seed();
    newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    await within(panel).findByRole('button', { name: 'Link Krebs cycle' });
    await act(() => app.storage.write('archiveNote', app.userId, krebs));

    await waitFor(() => expect(within(panel).queryByRole('button', { name: 'Link Krebs cycle' })).toBeNull());
  });

  it('suggests no related notes while the server has them off, and still a deck and tags', async () => {
    const user = setup();
    const { ai, newNote } = seed();
    ai.failRelated = 404;
    newNote();

    await writeNote(user);
    await pause(aPause);

    const panel = await details();
    await within(panel).findByRole('group', { name: askedDeck('Cell Biology') });
    expect(asked(panel)).toContain(askedTag('membranes'));
    await waitFor(() => expect(ai.related).toHaveLength(1));
    await pause(typingGap);
    expect(linkButtons(panel)).toEqual([]);
  });
});

describe('a new note none of your tags fit', () => {
  const model = { deck: () => null, tags: () => [], newTags: () => ['krebs cycle', 'atp'] };
  const more = ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast';

  it('is given two new tags under Autopilot, asking about neither', async () => {
    const user = setup();
    const { app, newNote } = seed(model, () => true, 'autopilot');
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);

    await waitFor(() => expect(app.stored(id())?.tags).toEqual(['krebs cycle', 'atp']));
    const panel = await details();
    expect(within(panel).getByRole('button', { name: 'Remove tag krebs cycle' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Remove tag atp' })).toBeInTheDocument();
    expect(asked(panel)).toEqual([]);
  });

  it('is asked about each new tag under Copilot, told it is new, and given only the one you add', async () => {
    const user = setup();
    const { app, ai, newNote } = seed(model);
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    const panel = await details();
    await within(panel).findByRole('group', { name: askedNewTag('krebs cycle') });
    expect(asked(panel)).toEqual([askedNewTag('krebs cycle'), askedNewTag('atp')]);
    expect(app.stored(id())?.tags).toEqual([]);

    await answer(user, panel, askedNewTag('krebs cycle'), 'Add');
    await waitFor(() => expect(app.stored(id())?.tags).toEqual(['krebs cycle']));
    await waitFor(() => expect(asked(panel)).toEqual([askedNewTag('atp')]));
    await answer(user, panel, askedNewTag('atp'), 'Not now');
    await typeInNote(user, more);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(2));
    await pause(typingGap);

    expect(asked(panel)).toEqual([]);
    expect(app.stored(id())?.tags).toEqual(['krebs cycle']);
  }, 15_000);

  it('gets back no new tag you removed, nor others in its place, as the note changes', async () => {
    const user = setup();
    const { app, ai, newNote } = seed(
      { ...model, newTags: ({ content }) => (content.includes('light') ? ['krebs cycle', 'chloroplasts'] : ['krebs cycle', 'atp']) },
      () => true,
      'autopilot',
    );
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(app.stored(id())?.tags).toEqual(['krebs cycle', 'atp']));
    await user.click(within(await details()).getByRole('button', { name: 'Remove tag krebs cycle' }));
    await waitFor(() => expect(app.stored(id())?.tags).toEqual(['atp']));
    await typeInNote(user, more);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(2));
    await pause(aPause);

    expect(app.stored(id())?.tags).toEqual(['atp']);
  }, 15_000);

  it('is given your own tag rather than a near-copy of it', async () => {
    const user = setup();
    const { app, newNote } = seed({ ...model, newTags: () => ['membrane', 'atp'] }, () => true, 'autopilot');
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);

    await waitFor(() => expect(app.stored(id())?.tags).toEqual(['membranes']));
  });

  it('is given no new tag beside your own that the AI named as new', async () => {
    const user = setup();
    const { app, newNote } = seed({ ...model, newTags: () => ['membranes', 'atp'] }, () => true, 'autopilot');
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(app.stored(id())?.tags).toContain('membranes'));
    await pause(aPause);

    expect(app.stored(id())?.tags).toEqual(['membranes']);
  });

  it('is given no new tag you removed from all your notes', async () => {
    const user = setup();
    const { app, newNote } = seed({ ...model, newTags: () => ['organelle', 'atp'] }, () => true, 'autopilot');
    removeTag(app.db, app.userId, 'organelles');
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);

    await waitFor(() => expect(app.stored(id())?.tags).toEqual(['atp']));
  });

  it('is still filed by an API from before new tags', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = seed({ tags: () => [], newTags: model.newTags }, () => true, 'autopilot');
    ai.beforeNewTags = true;
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);

    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: cells, tags: [] }));
  });

  it.each([
    ['two new tags', ['krebs cycle', 'atp'], ['krebs cycle', 'atp']],
    ['your own tag rather than a near-copy of it', ['membrane', 'atp'], ['membranes']],
  ])('is given %s when you leave it before the reply comes', async (_what, newTags, given) => {
    const user = setup();
    const { app, newNote } = seed({ ...model, newTags: () => newTags }, () => true, 'autopilot');
    const { id } = newNote();
    await writeNote(user);
    await waitFor(() => expect(id()).not.toBe('new'));
    const noteId = id();

    await user.click(screen.getByRole('link', { name: 'Home' }));
    await screen.findByRole('region', { name: 'Your notes' });

    await waitFor(() => expect(app.stored(noteId)?.tags).toEqual(given));
  });
});

describe('a new note under Autopilot', () => {
  const autopilot = (model: Model = {}) => seed(model, () => true, 'autopilot');

  it('is filed in the suggested deck and given the suggested tags, asking about neither', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot();
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);

    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: cells, tags: ['membranes', 'energy'] }));
    const panel = await details();
    expect(within(panel).getByRole('button', { name: 'Deck: Cell Biology' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Remove tag membranes' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Remove tag energy' })).toBeInTheDocument();
    expect(asked(panel)).toEqual([]);
    expect(ai.sent[0]).toMatchObject({ noteId: id() });
  });

  it('adds back no tag you removed, and keeps the deck you moved it to, as the note changes', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot();
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: cells, tags: ['membranes', 'energy'] }));
    const panel = await details();
    await user.click(within(panel).getByRole('button', { name: 'Remove tag membranes' }));
    await user.click(within(panel).getByRole('button', { name: 'Deck: Cell Biology' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Deck' })).getByRole('option', { name: 'Ungrouped' }));
    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: null, tags: ['energy'] }));

    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast');
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(2));
    await pause(aPause);

    expect(app.stored(id())).toMatchObject({ topicId: null, tags: ['energy'] });
    expect(asked(panel)).toEqual([]);
  }, 15_000);

  it('keeps the deck you chose before the reply came, and adds the tags', async () => {
    const user = setup();
    const { app, ai, genetics, newNote } = autopilot();
    const release = ai.hold();
    const { id } = newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
    const panel = await details();
    await user.click(within(panel).getByRole('button', { name: 'Deck: Ungrouped' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Deck' })).getByRole('option', { name: 'Genetics' }));
    release();
    await pause(aPause);

    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: genetics, tags: ['membranes', 'energy'] }));
  });
});

describe('a new note you leave before it is filed', () => {
  const autopilot = (model: Model = {}) => seed(model, () => true, 'autopilot');
  const leave = async (user: User) => {
    await user.click(screen.getByRole('link', { name: 'Home' }));
    await screen.findByRole('region', { name: 'Your notes' });
  };
  const more = ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast';

  it('is filed and tagged under Autopilot, though you left straight after the last key', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot();
    const { id } = newNote();
    await writeNote(user);
    await waitFor(() => expect(id()).not.toBe('new'));
    const noteId = id();

    await leave(user);

    await waitFor(() => expect(app.stored(noteId)).toMatchObject({ topicId: cells, tags: ['membranes', 'energy'] }));
    expect(ai.sent).toHaveLength(1);
    expect(ai.sent[0]).toMatchObject({ noteId, title: 'Mitochondria', content: 'Mitochondria have two membranes and cristae.' });
    expect(app.stored(noteId)?.content).toBe('Mitochondria have two membranes and cristae.');
  });

  it('is filed by the reply already on its way as you left, without asking again', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot();
    const release = ai.hold();
    const { id } = newNote();
    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
    const noteId = id();

    await leave(user);
    release();

    await waitFor(() => expect(app.stored(noteId)).toMatchObject({ topicId: cells, tags: ['membranes', 'energy'] }));
    expect(ai.sent).toHaveLength(1);
  });

  /** Keeps every read of one kind from starting until released. */
  const holdRead = (app: App, name: string) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const read = app.storage.read as (asked: string, ...args: unknown[]) => Promise<unknown>;
    vi.spyOn(app.storage, 'read').mockImplementation((async (asked: string, ...args: unknown[]) => {
      if (asked === name) await held;
      return read(asked, ...args);
    }) as App['storage']['read']);
    return release;
  };
  const leaveAtOnce = async (user: User) => {
    await user.click(screen.getByRole('link', { name: 'Home' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Title' })).not.toBeInTheDocument());
  };

  it.each(['decks', 'topics', 'tags', 'aiMode'] as const)('is filed though you left before your %s had been read', async (name) => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot();
    const release = holdRead(app, name);
    const { id } = newNote();
    await writeNote(user);
    await waitFor(() => expect(id()).not.toBe('new'));
    const noteId = id();

    await leaveAtOnce(user);
    release();

    await waitFor(() => expect(app.stored(noteId)).toMatchObject({ topicId: cells, tags: ['membranes', 'energy'] }));
    expect(ai.sent).toHaveLength(1);
  });

  it('is not filed or asked about when it was left under Copilot, though its mode was read late and has changed since', async () => {
    const user = setup();
    const { app, ai, newNote } = seed();
    const releaseMode = holdRead(app, 'aiMode');
    const releaseReply = ai.hold();
    const { id } = newNote();
    await writeNote(user);
    await waitFor(() => expect(id()).not.toBe('new'));
    const noteId = id();
    await pause(aPause);

    await leaveAtOnce(user);
    releaseMode();
    await pause(typingGap);
    await act(async () => void (await app.storage.write('changeAiMode', app.userId, 'autopilot')));
    releaseReply();
    await pause(aPause);

    expect(app.stored(noteId)).toMatchObject({ topicId: null, tags: [] });
    expect(ai.sent).toEqual([]);
  });

  /** Makes a substantial change to the note and takes it back, before a pause. */
  const changeAndUndo = () => {
    const title = screen.getByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: `Mitochondria${more}` } });
    fireEvent.change(title, { target: { value: 'Mitochondria' } });
  };

  it('is asked about again when its first ask was dropped for a change since undone', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot();
    const release = ai.hold();
    const { id } = newNote();
    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
    const noteId = id();
    changeAndUndo();
    release();

    await leave(user);

    await waitFor(() => expect(app.stored(noteId)?.topicId).toBe(cells));
    expect(ai.sent).toHaveLength(2);
    expect(ai.sent[1]).toMatchObject({ title: 'Mitochondria', content: 'Mitochondria have two membranes and cristae.' });
  });

  it.each([
    ['answered', undefined],
    ['failed', 502],
  ])('is not asked about again when its first ask %s before a change since undone', async (_how, fail) => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot();
    ai.fail = fail;
    const { id } = newNote();
    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
    await pause(typingGap);
    if (!fail) await waitFor(() => expect(app.stored(id())?.topicId).toBe(cells));
    changeAndUndo();

    await leave(user);
    await pause(aPause);

    expect(ai.sent).toHaveLength(1);
  });

  it('is not filed or asked about under Copilot', async () => {
    const user = setup();
    const { app, ai, newNote } = seed();
    const { id } = newNote();
    await writeNote(user);
    await waitFor(() => expect(id()).not.toBe('new'));
    const noteId = id();

    await leave(user);
    await pause(aPause);

    expect(ai.sent).toEqual([]);
    expect(app.stored(noteId)).toMatchObject({ topicId: null, tags: [] });
  });

  it('is asked about no more once it has been filed', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot();
    const { id } = newNote();
    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(app.stored(id())?.topicId).toBe(cells));

    await leave(user);
    await pause(aPause);

    expect(ai.sent).toHaveLength(1);
  });

  it('keeps the deck you picked, here Ungrouped, and leaves off a tag you removed', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot({ tags: ({ content }) => (content.includes('light') ? ['membranes', 'organelles'] : ['membranes']) });
    const { id } = newNote();
    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: cells, tags: ['membranes'] }));
    const panel = await details();
    await user.click(within(panel).getByRole('button', { name: 'Remove tag membranes' }));
    await user.click(within(panel).getByRole('button', { name: 'Deck: Cell Biology' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Deck' })).getByRole('option', { name: 'Ungrouped' }));
    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: null, tags: [] }));
    const noteId = id();

    await typeInNote(user, more);
    await leave(user);

    await waitFor(() => expect(app.stored(noteId)?.tags).toEqual(['organelles']));
    expect(ai.sent).toHaveLength(2);
    expect(app.stored(noteId)?.topicId).toBeNull();
  }, 15_000);

  it.each([
    ['archived', (app: App, id: string) => app.storage.write('archiveNote', app.userId, id)],
    ['rewritten', (app: App, id: string) => app.storage.write('updateDocument', app.userId, id, { content: more })],
    ['put under Copilot', (app: App) => app.storage.write('changeAiMode', app.userId, 'copilot')],
  ])('is left as it is when it was %s before the reply came', async (_what, change) => {
    const user = setup();
    const { app, ai, newNote } = autopilot();
    const release = ai.hold();
    const { id } = newNote();
    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
    const noteId = id();
    await leave(user);
    await act(async () => void (await change(app, noteId)));
    const before = app.stored(noteId);

    release();
    await pause(aPause);

    expect(app.stored(noteId)).toEqual(before);
  });

  it('is tagged but keeps its deck when you moved it to one before the reply came', async () => {
    const user = setup();
    const { app, ai, genetics, newNote } = autopilot();
    const release = ai.hold();
    const { id } = newNote();
    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
    const noteId = id();
    await leave(user);
    await act(async () => void (await app.storage.write('moveNotes', app.userId, [noteId], genetics)));

    release();

    await waitFor(() => expect(app.stored(noteId)?.tags).toEqual(['membranes', 'energy']));
    expect(app.stored(noteId)?.topicId).toBe(genetics);
  });

  it('gets no tag that you removed everywhere or renamed before the reply came', async () => {
    const user = setup();
    const { app, ai, cells, newNote } = autopilot({ tags: () => ['membranes', 'energy', 'organelles'] });
    const release = ai.hold();
    const { id } = newNote();
    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
    const noteId = id();
    await leave(user);
    await act(async () => {
      await app.storage.write('removeTag', app.userId, 'membranes');
      await app.storage.write('renameTag', app.userId, 'energy', 'power');
    });

    release();

    await waitFor(() => expect(app.stored(noteId)?.topicId).toBe(cells));
    expect(app.stored(noteId)?.tags).toEqual(['organelles']);
  });

  it('is not sent once you have deleted it', async () => {
    const user = setup();
    const { app, ai, newNote } = autopilot();
    const { id } = newNote();
    await writeNote(user);
    await waitFor(() => expect(id()).not.toBe('new'));
    await act(async () => void (await app.storage.write('deleteDocument', app.userId, id())));

    await leave(user);
    await pause(aPause);

    expect(ai.sent).toEqual([]);
  });

  it('is not sent when the browser was offline while you wrote it', async () => {
    const user = setup();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { ai, newNote } = autopilot();
    newNote();
    await writeNote(user);

    await leave(user);
    await pause(aPause);

    expect(ai.sent).toEqual([]);
  });

  it('stays ungrouped when the AI fails', async () => {
    const user = setup();
    const { app, ai, newNote } = autopilot();
    ai.fail = 502;
    const { id } = newNote();
    await writeNote(user);
    await waitFor(() => expect(id()).not.toBe('new'));
    const noteId = id();

    await leave(user);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
    await pause(aPause);

    expect(app.stored(noteId)).toMatchObject({ topicId: null, tags: [] });
  });
});

describe('an existing note', () => {
  it('gets no deck, tag or link suggestions however much you type, under Autopilot too', async () => {
    const user = setup();
    const { app, ai } = seed({}, () => true, 'autopilot');
    app.note({ id: 'n1', title: 'Mitochondria', content: 'Mitochondria have two membranes.' });
    app.open('/notes/n1');

    await typeInNote(user, ' The inner membrane folds into cristae to hold more ATP synthase.');
    await pause(aPause);
    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast.');
    await pause(aPause);

    const panel = await details();
    expect(ai.sent).toEqual([]);
    expect(ai.related).toEqual([]);
    expect(within(panel).getByRole('button', { name: 'Deck: Ungrouped' })).toBeInTheDocument();
    expect(asked(panel)).toEqual([]);
    expect(app.stored('n1')).toMatchObject({ topicId: null, tags: [] });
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

    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(within(panel).queryByText(/AI suggestions are paused/)).toBeNull());
    await typeInNote(user, ' Photosynthesis turns light, water and carbon dioxide into sugar in the chloroplast.');
    await pause(aPause);

    expect(asked(panel)).toEqual([]);
    expect(ai.sent).toEqual([]);
    expect(ai.related).toEqual([]);
  });

  it('drops a reply on its way when the connection goes, even once it is back', async () => {
    const user = setup();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const { ai, newNote } = seed();
    const release = ai.hold();
    newNote();

    await writeNote(user);
    await pause(aPause);
    await waitFor(() => expect(ai.sent).toHaveLength(1));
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
    expect(asked(panel)).toEqual([]);
    expect(ai.sent).toHaveLength(1);
  });
});

import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revisionApp } from '../revision/test/revisionApp';
import { putCaretAtEnd } from '../test/caret';
import { fakeAi, type Model } from './test/fakeCaptureSuggest';

type User = ReturnType<typeof userEvent.setup>;
type Panel = Awaited<ReturnType<typeof details>>;

const aPause = 3000;

const capital = { title: 'Capital of Australia', content: 'Canberra, not Sydney.' };
const flashcard = { front: 'What is the capital of Australia?', back: 'Canberra', hint: 'Not Sydney' };
const cloze = { title: 'Australia', text: 'The capital of Australia is {{Canberra}}.', answers: ['Canberra'] };
const more = ' Parliament House opened there in 1988, on a hill above the lake that an American architect planned.';

const pause = (ms = aPause) =>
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

async function writeNote(user: User) {
  await user.type(await screen.findByRole('textbox', { name: 'Title' }), capital.title);
  await typeInNote(user, capital.content);
}

const line = (panel: Panel) => within(panel).queryByRole('button', { name: /drafted for revision/ });
const findLine = (panel: Panel, kind: 'Flashcard' | 'Cloze') =>
  within(panel).findByRole('button', { name: new RegExp(`^${kind} drafted for revision`) });
const action = (panel: Panel, name: string) => within(panel).getByRole('button', { name });

function seed(model: Model = {}, mode: 'autopilot' | 'copilot' = 'autopilot') {
  const app = revisionApp();
  app.settings({ aiMode: mode });
  const places = app.deck('Places');
  const ai = fakeAi(app.firebase, { deck: () => places, pick: () => 'flashcard', flashcard: () => flashcard, cloze: () => cloze, ...model });
  const newNote = () => {
    const opened = app.open('/notes/new');
    return { ...opened, id: () => opened.router.state.location.pathname.split('/').pop()! };
  };
  return { app, ai, places, newNote };
}

/** Opens a new note the AI has drafted a card for, and its line. */
async function openDraft(user: User, seeded: ReturnType<typeof seed>, kind: 'Flashcard' | 'Cloze' = 'Flashcard') {
  const { id } = seeded.newNote();
  await writeNote(user);
  await pause();
  const panel = await details();
  await user.click(await findLine(panel, kind));
  return { panel, id: id() };
}

const leave = async (user: User) => {
  await user.click(screen.getByRole('link', { name: 'Home' }));
  await screen.findByRole('region', { name: 'Your notes' });
};

const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a new note with no card', () => {
  it.each(['autopilot', 'copilot'] as const)('says it is saved before its draft comes, then shows that as one line with nothing to approve, under %s', async (mode) => {
    const user = setup();
    const { app, ai, newNote } = seed({}, mode);
    const release = ai.hold(({ kind }) => kind === 'pick');
    const { id } = newNote();

    await writeNote(user);
    await pause();
    await waitFor(() => expect(ai.drafts).toHaveLength(1));
    expect(screen.getByText('Saved')).toBeInTheDocument();
    expect(app.stored(id())).toMatchObject(capital);
    const panel = await details();
    expect(line(panel)).toBeNull();
    release();

    await findLine(panel, 'Flashcard');
    expect(within(panel).queryByText(flashcard.front)).toBeNull();
    expect(app.stored(id())?.flashcard).toEqual(flashcard);
    expect(ai.drafts).toEqual([{ kind: 'pick', noteId: id(), ...capital, decks: [], tags: [], userId: app.userId }]);
  });

  it('gets a cloze when the AI picks one', async () => {
    const user = setup();
    const { app, newNote } = seed({ pick: () => 'cloze' });
    const { id } = newNote();

    await writeNote(user);
    await pause();

    await findLine(await details(), 'Cloze');
    expect(app.stored(id())?.cloze).toEqual(cloze);
    expect(app.stored(id())?.flashcard).toBeUndefined();
  });

  it('stays plain when the AI picks none', async () => {
    const user = setup();
    const { app, ai, places, newNote } = seed({ pick: () => null });
    const { id } = newNote();

    await writeNote(user);
    await pause();
    await waitFor(() => expect(app.stored(id())?.topicId).toBe(places));
    await pause();

    expect(ai.drafts).toHaveLength(1);
    expect(line(await details())).toBeNull();
    expect(app.stored(id())).toMatchObject(capital);
    expect(app.stored(id())?.flashcard ?? app.stored(id())?.cloze).toBeUndefined();
  });

  it.each([
    ['an API from before it could pick a card', (ai: ReturnType<typeof fakeAi>) => (ai.beforePick = true)],
    ['a draft that fails', (ai: ReturnType<typeof fakeAi>) => (ai.failDrafts = 502)],
  ])('is filed as ever, with no card and no error, by %s', async (_what, set) => {
    const user = setup();
    const { app, ai, places, newNote } = seed({ tags: () => ['capitals'] });
    app.note({ tags: ['capitals'] });
    set(ai);
    const { id } = newNote();

    await writeNote(user);
    await pause();

    await waitFor(() => expect(app.stored(id())).toMatchObject({ topicId: places, tags: ['capitals'] }));
    await pause();
    expect(ai.drafts).toHaveLength(1);
    expect(line(await details())).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(app.stored(id())?.flashcard).toBeUndefined();
  });

  it('asks for no draft when it was written offline', async () => {
    const user = setup();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { app, ai, newNote } = seed();
    const { id } = newNote();

    await writeNote(user);
    await pause();
    const noteId = id();
    await leave(user);
    await pause();

    expect(ai.drafts).toEqual([]);
    expect(app.stored(noteId)).toMatchObject(capital);
  });

  it('asks for no draft while it has only a title', async () => {
    const user = setup();
    const { ai, newNote } = seed();
    newNote();

    await user.type(await screen.findByRole('textbox', { name: 'Title' }), capital.title);
    await pause();

    expect(ai.sent).toHaveLength(1);
    expect(ai.drafts).toEqual([]);
  });

  it('gets another draft in place of an untouched one as its text grows', async () => {
    const user = setup();
    const { app, ai, newNote } = seed({ pick: ({ content }) => (content.includes('Parliament') ? 'cloze' : 'flashcard') });
    const { id } = newNote();
    await writeNote(user);
    await pause();
    const panel = await details();
    await findLine(panel, 'Flashcard');

    await typeInNote(user, more);
    await pause();

    await findLine(panel, 'Cloze');
    expect(ai.drafts).toHaveLength(2);
    expect(app.stored(id())?.flashcard).toBeUndefined();
    expect(within(panel).getByRole('heading', { name: 'Cards · 1' })).toBeInTheDocument();
  }, 15_000);
});

describe('a new note with a card of its own', () => {
  async function addCard(user: User, panel: Panel) {
    await user.click(action(panel, 'Add flashcard'));
    await user.type(within(panel).getByRole('textbox', { name: 'Front' }), 'Capital?');
    await user.type(within(panel).getByRole('textbox', { name: 'Back' }), 'Canberra');
  }

  it('asks for no draft, then or once you leave it', async () => {
    const user = setup();
    const { app, ai, newNote } = seed();
    const { id } = newNote();
    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'A');
    const panel = await details();
    await waitFor(() => expect(action(panel, 'Add flashcard')).toBeEnabled());
    await addCard(user, panel);
    await user.click(action(panel, 'Add card'));
    await waitFor(() => expect(app.stored(id())?.flashcard).toBeDefined());

    await typeInNote(user, capital.content);
    await pause();
    const noteId = id();
    await leave(user);
    await pause();

    expect(ai.drafts).toEqual([]);
    expect(app.stored(noteId)?.flashcard).toEqual({ front: 'Capital?', back: 'Canberra', hint: '' });
    expect(app.stored(noteId)?.cloze).toBeUndefined();
  }, 15_000);

  it.each(['Add card', 'Cancel'])('keeps a draft that comes while you write a card out of its way until you choose %s', async (choice) => {
    const user = setup();
    const { app, ai, newNote } = seed({ pick: () => 'cloze' });
    const release = ai.hold(({ kind }) => kind === 'pick');
    const { id } = newNote();
    await writeNote(user);
    await pause();
    await waitFor(() => expect(ai.drafts).toHaveLength(1));
    const panel = await details();
    await addCard(user, panel);
    release();
    await pause();
    expect(app.stored(id())?.cloze).toBeUndefined();

    await user.click(action(panel, choice));
    await pause();

    if (choice === 'Cancel') await findLine(panel, 'Cloze');
    else {
      expect(app.stored(id())?.flashcard).toEqual({ front: 'Capital?', back: 'Canberra', hint: '' });
      expect(app.stored(id())?.cloze).toBeUndefined();
    }
  }, 15_000);
});

describe('a note you leave before its draft comes', () => {
  it.each(['autopilot', 'copilot'] as const)('is given the draft, though you left straight after the last key, under %s', async (mode) => {
    const user = setup();
    const { app, ai, newNote } = seed({}, mode);
    const { id } = newNote();
    await writeNote(user);
    await waitFor(() => expect(id()).not.toBe('new'));
    const noteId = id();

    await leave(user);

    await waitFor(() => expect(app.stored(noteId)?.flashcard).toEqual(flashcard));
    expect(ai.drafts).toHaveLength(1);
  });

  it('is given the one already on its way, without asking again', async () => {
    const user = setup();
    const { app, ai, newNote } = seed();
    const release = ai.hold(({ kind }) => kind === 'pick');
    const { id } = newNote();
    await writeNote(user);
    await pause();
    await waitFor(() => expect(ai.drafts).toHaveLength(1));
    const noteId = id();

    await leave(user);
    release();

    await waitFor(() => expect(app.stored(noteId)?.flashcard).toEqual(flashcard));
    expect(ai.drafts).toHaveLength(1);
  });

  it('asks for none once you have deleted it', async () => {
    const user = setup();
    const { app, ai, newNote } = seed();
    const { id } = newNote();
    await writeNote(user);
    await waitFor(() => expect(id()).not.toBe('new'));
    await act(async () => void (await app.storage.write('deleteDocument', app.userId, id())));

    await leave(user);
    await pause();

    expect(ai.drafts).toEqual([]);
  });
});

describe('the line, once opened', () => {
  it('shows the whole card, and closes again', async () => {
    const user = setup();
    const { panel } = await openDraft(user, seed());

    expect(within(panel).getByText(flashcard.front)).toBeInTheDocument();
    expect(within(panel).getByText('Canberra')).toBeInTheDocument();
    expect(within(panel).getByText('Not Sydney')).toBeInTheDocument();

    await user.click(line(panel)!);
    expect(within(panel).queryByText(flashcard.front)).toBeNull();
  });

  it('makes the card yours once you edit it, and no later draft replaces it', async () => {
    const user = setup();
    const seeded = seed();
    const { panel, id } = await openDraft(user, seeded);

    await user.click(action(panel, 'Edit'));
    const back = within(panel).getByRole('textbox', { name: 'Back' });
    await user.clear(back);
    await user.type(back, 'Canberra, in the ACT');
    await user.click(action(panel, 'Save card'));
    await waitFor(() => expect(seeded.app.stored(id)?.flashcard?.back).toBe('Canberra, in the ACT'));
    expect(line(panel)).toBeNull();
    await within(panel).findByRole('button', { name: 'Edit flashcard' });

    await typeInNote(user, more);
    await pause();
    await leave(user);
    await pause();
    expect(seeded.ai.drafts).toHaveLength(1);
    expect(seeded.app.stored(id)?.flashcard).toEqual({ ...flashcard, back: 'Canberra, in the ACT' });
  }, 15_000);

  it('leaves a plain note when you remove the card, and drafts it no other', async () => {
    const user = setup();
    const seeded = seed();
    const { panel, id } = await openDraft(user, seeded);

    await user.click(action(panel, 'Remove'));
    await waitFor(() => expect(seeded.app.stored(id)?.flashcard).toBeUndefined());
    expect(line(panel)).toBeNull();
    expect(action(panel, 'Add flashcard')).toBeEnabled();

    await typeInNote(user, more);
    await pause();
    await leave(user);
    await pause();
    expect(seeded.ai.drafts).toHaveLength(1);
    expect(seeded.app.stored(id)?.flashcard ?? seeded.app.stored(id)?.cloze).toBeUndefined();
  }, 15_000);

  it('rewrites the card as the same kind, or as the other', async () => {
    const user = setup();
    let written = 0;
    const seeded = seed({ flashcard: () => ({ ...flashcard, front: `Question ${++written}` }) });
    const { panel, id } = await openDraft(user, seeded);

    await user.click(action(panel, 'Rewrite'));
    await within(panel).findByText('Question 2');
    expect(seeded.app.stored(id)?.flashcard?.front).toBe('Question 2');
    expect(seeded.ai.drafts.at(-1)).toMatchObject({ kind: 'flashcard', noteId: id, ...capital, decks: [], tags: [] });

    await user.click(action(panel, 'Make it a cloze'));
    await findLine(panel, 'Cloze');
    expect(seeded.app.stored(id)?.cloze).toEqual(cloze);
    expect(seeded.app.stored(id)?.flashcard).toBeUndefined();
    expect(action(panel, 'Make it a flashcard')).toBeEnabled();
  });

  it('keeps the kind you chose as you write on', async () => {
    const user = setup();
    const seeded = seed();
    const { panel, id } = await openDraft(user, seeded);
    await user.click(action(panel, 'Make it a cloze'));
    await findLine(panel, 'Cloze');

    await typeInNote(user, more);
    await pause();
    await leave(user);
    await pause();

    expect(seeded.ai.drafts).toHaveLength(2);
    expect(seeded.app.stored(id)?.cloze).toEqual(cloze);
  }, 15_000);

  it.each([
    ['fails', (ai: ReturnType<typeof fakeAi>) => void (ai.failDrafts = 502)],
    ['has no card of that kind', () => {}],
  ])('keeps the card it has, and says so beside it, when a rewrite %s', async (_how, set) => {
    const user = setup();
    const seeded = seed({ cloze: () => null });
    const { panel, id } = await openDraft(user, seeded);
    set(seeded.ai);

    await user.click(action(panel, 'Make it a cloze'));

    await within(panel).findByText('Memory Lab couldn’t rewrite it. Try again.');
    expect(within(panel).getByText(flashcard.front)).toBeInTheDocument();
    expect(seeded.app.stored(id)?.flashcard).toEqual(flashcard);
    expect(action(panel, 'Make it a cloze')).toBeEnabled();
  });

  it('can be edited or removed offline, but not rewritten', async () => {
    const user = setup();
    const { panel } = await openDraft(user, seed());

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event('offline')));

    expect(action(panel, 'Rewrite')).toBeDisabled();
    expect(action(panel, 'Make it a cloze')).toBeDisabled();
    expect(action(panel, 'Edit')).toBeEnabled();
    expect(action(panel, 'Remove')).toBeEnabled();
  });

  it('offers no other kind when the note has a card of that kind too', async () => {
    const user = setup();
    const { app } = seed();
    app.note({ id: 'n1', ...capital, flashcard, draftedCard: { flashcard }, cloze });
    app.open('/notes/n1');
    const panel = await details();

    await user.click(await findLine(panel, 'Flashcard'));

    expect(action(panel, 'Rewrite')).toBeEnabled();
    expect(within(panel).queryByRole('button', { name: 'Make it a cloze' })).toBeNull();
    expect(action(panel, 'Edit cloze')).toBeEnabled();
  });
});

describe('a note opened later', () => {
  it('still shows an untouched draft as its line, and one edited elsewhere as your card', async () => {
    const { app } = seed();
    app.note({ id: 'untouched', ...capital, flashcard, draftedCard: { flashcard } });
    app.note({ id: 'edited', ...capital, flashcard: { ...flashcard, back: 'Canberra!' }, draftedCard: { flashcard } });

    const first = app.open('/notes/untouched');
    await findLine(await details(), 'Flashcard');
    first.unmount();
    app.open('/notes/edited');
    const panel = await details();
    await within(panel).findByRole('button', { name: 'Edit flashcard' });
    expect(line(panel)).toBeNull();
  });

  it('is asked for no draft however much you write in it', async () => {
    const user = setup();
    const { app, ai } = seed();
    app.note({ id: 'n1', ...capital });
    app.open('/notes/n1');

    await typeInNote(user, more);
    await pause();
    await leave(user);
    await pause();

    expect(ai.drafts).toEqual([]);
  }, 15_000);

  it('is given a draft once you write the text of a note you made by linking to it', async () => {
    const user = setup();
    const { app, ai, newNote } = seed();
    app.note({ title: 'Parliament' });
    const { router } = newNote();
    // user-event reads [[ as one [.
    await typeInNote(user, '[[[[Capital of Australia');
    await user.click(await screen.findByRole('option', { name: 'Create note “Capital of Australia”' }));
    await user.click(await within(await details()).findByRole('link', { name: capital.title }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue(capital.title));
    const id = router.state.location.pathname.split('/').pop()!;
    ai.sent.length = 0;
    await pause();
    expect(ai.drafts.filter(({ noteId }) => noteId === id)).toEqual([]);

    await typeInNote(user, capital.content);
    await pause();

    await findLine(await details(), 'Flashcard');
    expect(app.stored(id)?.flashcard).toEqual(flashcard);
    expect(ai.sent).toEqual([]);
  }, 15_000);

  it('is given a draft once you write the text of a note begun in Connections, and keeps the kind you chose when opened again', async () => {
    const user = setup();
    const { app, ai } = seed();
    app.note({ title: 'Parliament', content: 'It sits in the [[Capital of Australia]].' });
    const { router } = app.open('/connections');
    await user.click(await screen.findByRole('button', { name: 'Capital of Australia (not written yet)' }));
    await user.click(await screen.findByRole('button', { name: 'Write it' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue(capital.title));
    const id = router.state.location.pathname.split('/').pop()!;
    await typeInNote(user, capital.content);
    await pause();
    const panel = await details();
    await user.click(await findLine(panel, 'Flashcard'));
    await user.click(action(panel, 'Make it a cloze'));
    await findLine(panel, 'Cloze');
    const asked = ai.drafts.length;

    await leave(user);
    await act(() => router.navigate(-1));
    await typeInNote(user, more);
    await pause();

    expect(ai.drafts).toHaveLength(asked);
    expect(app.stored(id)?.cloze).toEqual(cloze);
  }, 15_000);
});

describe('a note of a word and what it means', () => {
  it('is given a card though that is only two words, which are too few for a deck', async () => {
    const user = setup();
    const { app, ai, newNote } = seed();
    const { id } = newNote();
    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'chat');
    await typeInNote(user, 'cat');
    await pause();

    await findLine(await details(), 'Flashcard');
    expect(ai.sent).toEqual([]);
    expect(app.stored(id())?.flashcard).toEqual(flashcard);
  });

  it('is given another once you finish a word the first was drafted without', async () => {
    const user = setup();
    const { ai, newNote } = seed();
    newNote();
    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'chat');
    await typeInNote(user, 'ca');
    await pause();
    await waitFor(() => expect(ai.drafts).toHaveLength(1));
    await typeInNote(user, 't');
    await pause();

    await waitFor(() => expect(ai.drafts.map(({ content }) => content)).toEqual(['ca', 'cat']));
  });
});

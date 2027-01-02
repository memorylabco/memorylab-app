import { completionReply, streamReply, type AiReply } from '@memorylab/agent/test/fakeAiEndpoint';
import { createDocument, createNote, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { act } from 'react';

import { ai, ask, COMPLETION, goOffline, openApp, openStudyAi, panel, selectText, STREAM } from './test/studyAiApp';

// The panel and the agent load when the panel first opens; compiling them once here keeps that out of each test's time.
beforeAll(async () => {
  await Promise.all([import('./StudyAiPanel'), import('./session')]);
}, 60_000);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type User = ReturnType<typeof userEvent.setup>;

const ANSWER = 'More inner membrane holds more **electron transport chains**.';

function cellBiology(db: Database, userId: string) {
  createDocument(db, { id: 'bio', userId, contentType: 'deck', title: 'Cell Biology', customization: { color: '#FBA73B' } });
  createNote(db, userId, 'mito', { title: 'Mitochondria — structure', content: 'Cristae fold.', tags: [], topicId: 'bio' });
  createNote(db, userId, 'etc', { title: 'Electron transport chain', content: 'Pumps protons.', tags: [], topicId: 'bio' });
}

const notesTitled = (db: Database, userId: string, title: string) =>
  db
    .select()
    .from(content)
    .all()
    .filter((row) => row.userId === userId && row.document.title === title && !row.deleted)
    .map((row) => row.document);

const sentWith = (preset: string) => ai.sent.filter((request) => request.body.preset === preset);

const flashcardReply = (front: string, back: string, deckId: string | null) =>
  completionReply(JSON.stringify({ flashcard: { front, back, hint: '' }, cloze: null, deckId, tags: [] }));

/** A completion whose body arrives only once `release()` is called, as a model still drafting it. */
function heldReply(reply: AiReply): { reply: AiReply; release: () => void } {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const body = (reply.response as Response).text();
  const held = new ReadableStream<Uint8Array>({
    async start(controller) {
      const text = await body;
      await released;
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
  return { reply: { calls: [], response: new Response(held, { headers: { 'Content-Type': 'application/json' } }) }, release };
}

/** Asks on a new thread, which the AI names `thread`, and waits for `answer`. */
async function askAndWait(user: User, question: string, answer: string, thread = 'Cristae and ATP output') {
  ai.reply(COMPLETION, completionReply(thread));
  ai.reply(STREAM, streamReply({ content: answer }));
  await ask(user, question);
  await within(panel()).findByRole('button', { name: thread });
  return within(panel()).getByRole('group', { name: 'Answer' });
}

describe('an answer', () => {
  it('shows the notes it read as chips that open them', async () => {
    const { router } = openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_id', arguments: '{"noteId":"etc"}' }] }));

    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);

    await user.click(within(answer).getByRole('link', { name: 'Electron transport chain' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/notes/etc'));
  });

  it("keeps a chip in its deck's colour once the deck is archived", async () => {
    const { db, userId } = openApp('/', cellBiology);
    updateDocument(db, userId, 'bio', { isArchived: true });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_id', arguments: '{"noteId":"etc"}' }] }));

    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);

    const chip = within(answer).getByRole('link', { name: 'Electron transport chain' });
    await waitFor(() => expect(chip.firstElementChild).toHaveStyle({ backgroundColor: 'rgb(251, 167, 59)' }));
  });

  it('says it read none of the notes when it answers from general knowledge', async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);

    const answer = await askAndWait(user, 'Who won the 1998 World Cup?', 'France.');

    expect(answer).toHaveTextContent('Study AI read none of your notes for this answer. It can use general knowledge.');
    expect(within(answer).queryByRole('link')).not.toBeInTheDocument();
    expect(panel()).not.toHaveTextContent('Answers come from your notes');
    expect(panel()).toHaveTextContent('Uses your notes and general knowledge, so check what matters.');
  });

  it('names the open note and the notes it links to as read, once each', async () => {
    openApp('/notes/mito', (db, userId) => {
      cellBiology(db, userId);
      updateDocument(db, userId, 'mito', { content: 'Cristae fold. See [[etc|the chain]].' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    await within(panel()).findByText(/and 1 linked note/);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_id', arguments: '{"noteId":"etc"}' }] }));

    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);

    expect(answer).toHaveTextContent('Study AI read the text of these for this answer. It can also use general knowledge.');
    await waitFor(() =>
      expect(within(answer).getAllByRole('link').map((link) => link.textContent)).toEqual(['Mitochondria — structure', 'Electron transport chain']),
    );
  });

  it('links an open page it read to the page', async () => {
    openApp('/pages/week3', (db, userId) => {
      createDocument(db, {
        id: 'week3',
        userId,
        contentType: 'page',
        title: 'Week 3 — Energy',
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ATP synthase spins.' }] }] },
      });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    await within(panel()).findByText(/Reading/);

    const answer = await askAndWait(user, 'How does it make ATP?', 'It turns like a rotor.');

    expect(await within(answer).findByRole('link', { name: 'Week 3 — Energy' })).toHaveAttribute('href', '/pages/week3');
  });

  it("says it looked but read no note's text when it only listed them", async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_deck', arguments: '{"deckId":"bio"}' }] }));

    const answer = await askAndWait(user, 'How many notes are in Cell Biology?', 'Two.');

    expect(answer).toHaveTextContent('Study AI looked through your notes for this answer, but read the text of none. It can also use general knowledge.');
  });

  it('says a follow-up read nothing new, and can use what was read earlier in the thread', async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_id', arguments: '{"noteId":"etc"}' }] }));
    await askAndWait(user, 'What does the chain do?', 'It pumps protons.');

    ai.reply(STREAM, streamReply({ content: 'Across the inner membrane.' }));
    await ask(user, 'Where to?');

    await within(panel()).findByText('Across the inner membrane.');
    await waitFor(() => expect(within(panel()).getAllByRole('group', { name: 'Answer' })).toHaveLength(2));
    const [first, second] = within(panel()).getAllByRole('group', { name: 'Answer' });
    expect(first).toHaveTextContent('Study AI read the text of these for this answer.');
    expect(second).toHaveTextContent('Study AI read nothing new for this answer. It can use what it saw earlier in this thread, and general knowledge.');
  });

  it('says a follow-up to a list of titles can use what was seen earlier, not that it has nothing from the notes', async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_deck', arguments: '{"deckId":"bio"}' }] }));
    await askAndWait(user, 'List my notes', 'Two notes.');

    ai.reply(STREAM, streamReply({ content: 'Mitochondria.' }));
    await ask(user, 'What was the first title?');

    await waitFor(() => expect(within(panel()).getAllByRole('group', { name: 'Answer' })).toHaveLength(2));
    expect(within(panel()).getAllByRole('group', { name: 'Answer' })[1]).toHaveTextContent(
      'Study AI read nothing new for this answer. It can use what it saw earlier in this thread, and general knowledge.',
    );
  });

  it('says a look at titles after an earlier read looked again, and also has what was seen earlier', async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_id', arguments: '{"noteId":"etc"}' }] }));
    await askAndWait(user, 'What does the chain do?', 'It pumps protons.');

    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_2', name: 'get_notes_by_deck', arguments: '{"deckId":"bio"}' }] }));
    ai.reply(STREAM, streamReply({ content: 'Two notes.' }));
    await ask(user, 'How many notes are there?');

    await waitFor(() => expect(within(panel()).getAllByRole('group', { name: 'Answer' })).toHaveLength(2));
    expect(within(panel()).getAllByRole('group', { name: 'Answer' })[1]).toHaveTextContent(
      'Study AI looked through your notes for this answer, but read the text of none. It can also use what it saw earlier in this thread, and general knowledge.',
    );
  });

  it('says an answer that read more notes also has those read earlier in the thread', async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_id', arguments: '{"noteId":"etc"}' }] }));
    await askAndWait(user, 'What does the chain do?', 'It pumps protons.');

    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_2', name: 'get_notes_by_id', arguments: '{"noteId":"mito"}' }] }));
    ai.reply(STREAM, streamReply({ content: 'Across the cristae.' }));
    await ask(user, 'Where to?');

    await waitFor(() => expect(within(panel()).getAllByRole('group', { name: 'Answer' })).toHaveLength(2));
    const second = within(panel()).getAllByRole('group', { name: 'Answer' })[1]!;
    expect(second).toHaveTextContent('Study AI read the text of these for this answer. It can also use what it saw earlier in this thread, and general knowledge.');
    expect(within(second).getByText('Mitochondria — structure')).toBeInTheDocument();
    expect(within(second).queryByText('Electron transport chain')).not.toBeInTheDocument();
  });

  it('still names a note it read that has been deleted since, without a link', async () => {
    const { storage, userId } = openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_id', arguments: '{"noteId":"etc"}' }] }));
    const answer = await askAndWait(user, 'What does the chain do?', 'It pumps protons.');
    await within(answer).findByRole('link', { name: 'Electron transport chain' });

    await act(() => storage.write('deleteDocument', userId, 'etc'));

    await waitFor(() => expect(within(answer).queryByRole('link')).not.toBeInTheDocument());
    expect(within(answer).getByText('Electron transport chain')).toBeInTheDocument();
  });

  it('shows the first notes of a long list it read, and the rest on request', async () => {
    const titles = Array.from({ length: 9 }, (_, i) => `Note ${i + 1}`);
    openApp('/', (db, userId) => {
      createDocument(db, { id: 'bio', userId, contentType: 'deck', title: 'Cell Biology' });
      for (const title of titles) createNote(db, userId, title, { title, content: 'Text.', tags: [], topicId: 'bio' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'get_notes_by_deck', arguments: '{"deckId":"bio","includeContent":true}' }] }));

    const answer = await askAndWait(user, 'Summarise my deck', 'It covers cells.');

    await waitFor(() => expect(within(answer).getAllByRole('link')).toHaveLength(6));
    await user.click(within(answer).getByRole('button', { name: '3 more' }));
    await waitFor(() => expect(within(answer).getAllByRole('link')).toHaveLength(9));
  });

  it('copies its text, without web links', async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    const answer = await askAndWait(user, 'Why do cristae matter?', 'See [the chain](https://example.com/etc) for **ATP**.');

    await user.click(within(answer).getByRole('button', { name: 'Copy answer' }));

    expect(await navigator.clipboard.readText()).toBe('See the chain for **ATP**.');
  });
});

describe('saving an answer as a note', () => {
  it('saves it, once checked, as a new note in Ungrouped titled after the thread, and Undo takes it away', async () => {
    const { db, userId } = openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);

    await user.click(within(answer).getByRole('button', { name: 'Save as note' }));
    const draft = within(panel()).getByRole('group', { name: 'New note' });
    expect(within(draft).getByRole('textbox', { name: 'Title' })).toHaveValue('Cristae and ATP output');
    expect(within(draft).getByRole('textbox', { name: 'Text' })).toHaveValue(ANSWER);
    expect(draft).toHaveTextContent('In Ungrouped');
    expect(notesTitled(db, userId, 'Cristae and ATP output')).toEqual([]);
    await user.dblClick(within(draft).getByRole('button', { name: 'Save note' }));

    const saved = await within(panel()).findByRole('group', { name: '1 change applied' });
    expect(saved).toHaveTextContent('Create note Cristae and ATP output');
    expect(notesTitled(db, userId, 'Cristae and ATP output')).toEqual([
      expect.objectContaining({ content: ANSWER, topicId: null, isArchived: false }),
    ]);

    await user.click(within(saved).getByRole('button', { name: 'Undo' }));
    expect(await within(panel()).findByRole('group', { name: 'Changes undone' })).toBeInTheDocument();
    expect(notesTitled(db, userId, 'Cristae and ATP output')).toEqual([]);
  });

  it('drafts a card for the note it saved, which Undo still takes away', async () => {
    const { db, userId } = openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);
    const flashcard = { front: 'What does more inner membrane hold?', back: 'More electron transport chains', hint: '' };
    ai.drafts({ flashcard });

    await user.click(within(answer).getByRole('button', { name: 'Save as note' }));
    await user.click(await within(panel()).findByRole('button', { name: 'Save note' }, { timeout: 2000 }));
    const saved = await within(panel()).findByRole('group', { name: '1 change applied' });

    await waitFor(() => expect(notesTitled(db, userId, 'Cristae and ATP output')[0]?.flashcard).toEqual(flashcard));
    expect(ai.askedToDraft).toEqual([expect.objectContaining({ title: 'Cristae and ATP output', content: ANSWER, decks: [], tags: [] })]);
    await user.click(within(saved).getByRole('button', { name: 'Undo' }));
    expect(await within(panel()).findByRole('group', { name: 'Changes undone' })).toBeInTheDocument();
    expect(notesTitled(db, userId, 'Cristae and ATP output')).toEqual([]);
  });

  it('writes its formulas between dollar signs, which a note never uses to escape typed text', async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    const answer = await askAndWait(user, 'What is force?', 'Force is \\(F\\):\n\n\\[ F = ma \\]\n\nIn code, `\\(F\\)`.');

    await user.click(within(answer).getByRole('button', { name: 'Save as note' }));

    const draft = within(panel()).getByRole('group', { name: 'New note' });
    expect(within(draft).getByRole('textbox', { name: 'Text' })).toHaveValue('Force is $F$:\n\n$$ F = ma $$\n\nIn code, `\\(F\\)`.');
  });

  it("keeps the draft, and says so, when the note couldn't be saved", async () => {
    const { db, userId, refuseNext } = openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);
    await user.click(within(answer).getByRole('button', { name: 'Save as note' }));
    const draft = within(panel()).getByRole('group', { name: 'New note' });

    refuseNext('applyStudyAiChanges');
    await user.click(within(draft).getByRole('button', { name: 'Save note' }));

    expect(await within(draft).findByRole('alert')).toHaveTextContent('Memory Lab couldn’t save this note.');
    expect(within(draft).getByRole('textbox', { name: 'Title' })).toHaveValue('Cristae and ATP output');
    expect(notesTitled(db, userId, 'Cristae and ATP output')).toEqual([]);
  });
});

describe('making a flashcard of an answer', () => {
  it('drafts a card to check, then saves it with the answer as a new note in the deck the AI suggests', async () => {
    const { db, userId } = openApp('/notes/mito', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);
    ai.reply(COMPLETION, flashcardReply('Why do more cristae make more ATP?', 'More membrane.', 'bio'));

    await user.click(within(answer).getByRole('button', { name: 'Make a flashcard' }));
    const draft = await within(panel()).findByRole('group', { name: 'New flashcard' });
    await waitFor(() => expect(draft).toHaveTextContent('In Cell Biology'));
    expect(sentWith('capture-suggest').at(-1)!.body.capture).toMatchObject({
      kind: 'flashcard',
      title: 'Cristae and ATP output',
      content: ANSWER,
      decks: [{ id: 'bio', title: 'Cell Biology' }],
    });
    const back = within(draft).getByRole('textbox', { name: 'Back' });
    expect(back).toHaveValue('More membrane.');
    await user.type(back, ' More chains.');
    await waitFor(() => expect(within(draft).getByRole('button', { name: 'Save flashcard' })).toBeEnabled());
    await user.click(within(draft).getByRole('button', { name: 'Save flashcard' }));

    expect(await within(panel()).findByRole('group', { name: '1 change applied' })).toHaveTextContent(
      'Create note Cristae and ATP output in Cell Biology',
    );
    expect(notesTitled(db, userId, 'Cristae and ATP output')).toEqual([
      expect.objectContaining({
        content: ANSWER,
        topicId: 'bio',
        flashcard: { front: 'Why do more cristae make more ATP?', back: 'More membrane. More chains.', hint: '' },
        studyAiCard: { flashcard: { front: 'Why do more cristae make more ATP?', back: 'More membrane.', hint: '' } },
      }),
    ]);
    expect(getDocument(db, userId, 'mito')?.flashcard).toBeUndefined();
  });

  it('keeps a note draft started while a flashcard was still being drafted', async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);
    const late = heldReply(flashcardReply('Why do cristae matter?', 'More membrane.', 'bio'));
    ai.reply(COMPLETION, late.reply);
    await user.click(within(answer).getByRole('button', { name: 'Make a flashcard' }));
    await within(panel()).findByText('Drafting a flashcard…');

    await user.click(within(answer).getByRole('button', { name: 'Save as note' }));
    await user.type(within(panel()).getByRole('textbox', { name: 'Title' }), ' today');
    await act(async () => late.release());

    const draft = within(panel()).getByRole('group', { name: 'New note' });
    expect(within(draft).getByRole('textbox', { name: 'Title' })).toHaveValue('Cristae and ATP output today');
    expect(within(panel()).queryByRole('group', { name: 'New flashcard' })).not.toBeInTheDocument();
  });

  it('offers no Try again while offline', async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);
    ai.reply(COMPLETION, { response: new Response('Bad gateway', { status: 502 }), calls: [] });
    await user.click(within(answer).getByRole('button', { name: 'Make a flashcard' }));
    await within(panel()).findByText('Study AI couldn’t draft a flashcard.');

    goOffline();

    expect(within(panel()).getByRole('button', { name: 'Try again' })).toBeDisabled();
  });

  it("says so when the card couldn't be drafted, and drafts it again on Try again", async () => {
    openApp('/', cellBiology);
    const user = userEvent.setup();
    await openStudyAi(user);
    const answer = await askAndWait(user, 'Why do cristae matter?', ANSWER);
    ai.reply(COMPLETION, { response: new Response('Bad gateway', { status: 502 }), calls: [] });

    await user.click(within(answer).getByRole('button', { name: 'Make a flashcard' }));

    expect(await within(panel()).findByText('Study AI couldn’t draft a flashcard.')).toBeInTheDocument();
    ai.reply(COMPLETION, flashcardReply('Why do cristae matter?', 'More membrane.', null));
    await user.click(within(panel()).getByRole('button', { name: 'Try again' }));
    const draft = await within(panel()).findByRole('group', { name: 'New flashcard' });
    await waitFor(() => expect(within(draft).getByRole('textbox', { name: 'Front' })).toHaveValue('Why do cristae matter?'));
    expect(draft).toHaveTextContent('In Ungrouped');
  });
});

describe('an explanation', () => {
  const EXPLANATION = 'Protons build up outside, and flow back through ATP synthase.';

  async function explain(user: User, insights: { title: string; content: string }[]) {
    await openStudyAi(user);
    const editor = await screen.findByRole('textbox', { name: 'Note' });
    await within(editor).findByText(/ATP synthase/);
    selectText(editor, 'uses that flow to make ATP');
    ai.reply(STREAM, streamReply({ content: EXPLANATION }));
    ai.reply(COMPLETION, completionReply(JSON.stringify({ insights })));
    await user.click(await within(panel()).findByRole('button', { name: 'Explain the selection' }));
    return within(panel()).findByRole('group', { name: 'Explanation' });
  }

  const energy = (db: Database, userId: string) => {
    cellBiology(db, userId);
    createNote(db, userId, 'energy', {
      title: 'Week 3 — Energy',
      content: 'ATP synthase lets them flow back and uses that flow to make ATP.',
      tags: [],
      topicId: null,
    });
  };

  it('offers its key terms, and drafts a flashcard from one as a new note', async () => {
    const { db, userId } = openApp('/notes/energy', energy);
    const user = userEvent.setup();
    const explanation = await explain(user, [
      { title: 'Proton gradient', content: 'More protons outside the inner membrane than in.' },
      { title: 'Chemiosmosis', content: 'Making ATP from the flow of protons.' },
    ]);
    const terms = await within(explanation).findByRole('group', { name: 'Key terms' });
    await within(terms).findByRole('button', { name: '+ Proton gradient' });
    expect(within(terms).getAllByRole('button').map((term) => term.textContent)).toEqual(['+ Proton gradient', '+ Chemiosmosis']);
    expect(sentWith('insight-extraction').at(-1)!.body.messages.at(-1)!.content).toBe(EXPLANATION);
    ai.reply(COMPLETION, flashcardReply('What builds up across the inner membrane?', 'A proton gradient.', 'bio'));

    await user.click(within(terms).getByRole('button', { name: '+ Proton gradient' }));
    const draft = await within(panel()).findByRole('group', { name: 'New flashcard' });
    expect(within(draft).getByRole('textbox', { name: 'Title' })).toHaveValue('Proton gradient');
    await waitFor(() => expect(within(draft).getByRole('button', { name: 'Save flashcard' })).toBeEnabled());
    await user.click(within(draft).getByRole('button', { name: 'Save flashcard' }));

    await within(panel()).findByRole('group', { name: '1 change applied' });
    expect(within(terms).getByRole('button', { name: '✓ Proton gradient' })).toBeDisabled();
    expect(notesTitled(db, userId, 'Proton gradient')).toEqual([
      expect.objectContaining({
        content: 'More protons outside the inner membrane than in.',
        topicId: 'bio',
        flashcard: { front: 'What builds up across the inner membrane?', back: 'A proton gradient.', hint: '' },
      }),
    ]);
  });

  it('hides its key terms while offline', async () => {
    openApp('/notes/energy', energy);
    const user = userEvent.setup();
    const explanation = await explain(user, [{ title: 'Proton gradient', content: 'More protons outside.' }]);
    await within(explanation).findByRole('group', { name: 'Key terms' });

    goOffline();

    expect(within(explanation).queryByRole('group', { name: 'Key terms' })).not.toBeInTheDocument();
  });

  it('keeps Undo for a note saved from it once a follow-up is answered', async () => {
    const { db, userId } = openApp('/notes/energy', energy);
    const user = userEvent.setup();
    const explanation = await explain(user, []);
    await user.click(within(explanation).getByRole('button', { name: 'Save as note' }));
    await user.click(within(panel()).getByRole('button', { name: 'Save note' }));
    await within(panel()).findByRole('group', { name: '1 change applied' });
    ai.reply(STREAM, streamReply({ content: 'Like water through a turbine.' }));

    await ask(user, 'Any analogy?');
    await within(panel()).findByText('Like water through a turbine.');

    await user.click(within(panel()).getByRole('button', { name: 'Undo' }));
    expect(await within(panel()).findByRole('group', { name: 'Changes undone' })).toBeInTheDocument();
    expect(notesTitled(db, userId, 'uses that flow to make ATP')).toEqual([]);
  });

  it('saves as a note titled after the selection', async () => {
    const { db, userId } = openApp('/notes/energy', energy);
    const user = userEvent.setup();
    const explanation = await explain(user, []);

    await user.click(within(explanation).getByRole('button', { name: 'Save as note' }));
    const draft = within(panel()).getByRole('group', { name: 'New note' });
    expect(within(draft).getByRole('textbox', { name: 'Title' })).toHaveValue('uses that flow to make ATP');
    await user.click(within(draft).getByRole('button', { name: 'Save note' }));

    await within(panel()).findByRole('group', { name: '1 change applied' });
    expect(notesTitled(db, userId, 'uses that flow to make ATP')).toEqual([expect.objectContaining({ content: EXPLANATION })]);
  });

  it('quizzes on the selection it explains, from the note it was selected in', async () => {
    const { router } = openApp('/notes/energy', energy);
    const user = userEvent.setup();
    const explanation = await explain(user, []);
    const question = {
      kind: 'fact',
      question: 'What does ATP synthase use to make ATP?',
      topic: 'how ATP synthase makes ATP',
      sourceId: 'energy',
      answer: 'The flow of protons.',
      explanation: 'protons flowing back turn it.',
      options: [
        { text: 'The flow of protons', correct: true, noteId: 'energy', why: '' },
        { text: 'Glucose', correct: false, noteId: 'energy', why: 'Glucose is broken down earlier.' },
      ],
    };
    ai.reply(COMPLETION, completionReply(JSON.stringify({ questions: [question] })));
    await act(() => router.navigate('/notes/mito'));

    await user.click(within(explanation).getByRole('button', { name: 'Quiz me on this' }));

    expect(await screen.findByRole('dialog', { name: 'Week 3 — Energy · from your selection' })).toBeInTheDocument();
    expect(sentWith('quiz-questions').at(-1)!.body.messages[0]!.content).toContain('uses that flow to make ATP');
  });
});

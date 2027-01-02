import { allNotes, createDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { sql } from 'drizzle-orm';
import { ScrollView } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { editorPage, editorText } from './test/editorPage';
import { acceptIdToken, network, speech, user, type AgentReply, type AgentRequest } from './test/fakes';
import { killApp } from './test/killApp';
import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.run(sql`drop trigger if exists unreadable`);
  db.run(sql`drop trigger if exists closing`);
  db.run(sql`drop trigger if exists closing_rest`);
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'd-words', userId: user.id, contentType: 'deck', title: 'Words' });
  createDocument(db, { id: 'n-old', userId: user.id, contentType: 'note', title: 'Old', content: 'Old', tags: ['vocab'] });
});

type Args = Record<string, unknown>;

const ubiquitous = {
  title: 'Ubiquitous',
  content: '*Adjective.* Found everywhere at once.',
  deckId: 'd-words',
  tags: ['vocab'],
  flashcard: { front: 'What does "ubiquitous" mean?', back: 'Found everywhere', hint: '' },
};

const word = (title: string): Args => ({
  title,
  content: `${title}, defined.`,
  flashcard: { front: `What does "${title.toLowerCase()}" mean?`, back: `${title}, defined.` },
});

const asked: AgentRequest[] = [];
let calls = 0;

/**
 * The model drafts with one draft_note call for each of `drafts` gives for the message, then says `reply`. A drafting
 * call is given the ids of the drafts it was told of, in order.
 */
function model(drafts: (message: string, ids: string[]) => Args[], reply = 'Here is your draft.', held?: Promise<void>) {
  asked.length = 0;
  network.model = () => '';
  network.agent = (request): AgentReply => {
    asked.push(request);
    const last = request.messages.at(-1)!;
    if (last.role === 'tool') return { tokens: [reply], until: held };
    const ids = request.messages.flatMap((message) => (message.role === 'tool' ? [JSON.parse(message.content!).id as string] : []));
    const args = drafts(last.content ?? '', ids);
    if (!args.length) return { tokens: [reply], until: held };
    return { toolCalls: args.map((draft) => ({ id: `call_${++calls}`, name: 'draft_note', arguments: JSON.stringify({ subject: 'English vocabulary', deckId: null, deckSubject: null, deckFits: typeof draft.deckId === 'string', ...draft }) })) };
  };
}

async function openStudyAi() {
  await renderRouter('./src/app', { initialUrl: '/' });
  jest.useRealTimers();
  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await screen.findByText('What do you want to ask or remember?');
}

async function send(message: string) {
  await fireEvent.changeText(screen.getByLabelText('Message'), message);
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
}

// The note form Edit opens, over the conversation, which stays in the tree.
function form() {
  let node = screen.getByRole('header', { name: 'New note' });
  while (node.type !== 'Modal') node = node.parent!;
  return within(node);
}

const drafts = (title: string) => screen.queryAllByLabelText(`Draft: ${title}`);
const draft = async (title: string) => within(await screen.findByLabelText(`Draft: ${title}`));
const notes = () => allNotes(db, user.id);
// What the model was told with the last message sent, before the message itself.
const toldModel = () => asked.at(-1)!.messages.filter((message) => message.role === 'user').map((message) => message.content);

test('a request gets a reply with a draft note: its title, content, card, deck and tags, and nothing is saved', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();

  await send('Add the word ubiquitous');

  const card = await draft('Ubiquitous');
  expect(card.getByText('Ubiquitous')).toBeVisible();
  expect(card.getByText('Adjective. Found everywhere at once.')).toBeVisible();
  expect(card.getByText('What does "ubiquitous" mean?')).toBeVisible();
  expect(card.getByText('Found everywhere')).toBeVisible();
  expect(card.getByText('Words')).toBeVisible();
  expect(card.getByText('#vocab')).toBeVisible();
  expect(card.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(card.getByRole('button', { name: 'Edit' })).toBeEnabled();
  expect(card.getByRole('button', { name: 'Remove' })).toBeEnabled();
  expect(screen.getByText('Here is your draft.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save all' })).toBeNull();
  expect(notes().map((note) => note.id)).toEqual(['n-old']);
});

test('a draft shows all of a long text and the hint of its card before it is saved', async () => {
  const lines = Array.from({ length: 12 }, (_, i) => `Fact ${i + 1}.`);
  model(() => [{ ...ubiquitous, content: lines.join('\n\n'), flashcard: { ...ubiquitous.flashcard, hint: 'Think of air' } }]);
  await openStudyAi();

  await send('Add the word ubiquitous');

  const card = await draft('Ubiquitous');
  for (const line of lines) {
    expect(card.getByText(line)).toBeVisible();
    expect(card.getByText(line).props.numberOfLines).toBeUndefined();
  }
  expect(card.getByText('Hint:')).toBeVisible();
  expect(card.getByText('Think of air')).toBeVisible();
});

test('a draft in no deck says so, before it is saved and after', async () => {
  model(() => [{ ...ubiquitous, deckId: null }]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  expect((await draft('Ubiquitous')).getByText('Not in a deck')).toBeVisible();

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Save' }));

  await (await draft('Ubiquitous')).findByText('Saved · first review tomorrow');
  expect((await draft('Ubiquitous')).getByText('Not in a deck')).toBeVisible();
});

test('a draft for an archived deck names that deck', async () => {
  createDocument(db, { id: 'd-latin', userId: user.id, contentType: 'deck', title: 'Latin', isArchived: true });
  model(() => [{ ...ubiquitous, deckId: 'd-latin' }]);
  await openStudyAi();

  await send('Add the word ubiquitous');

  expect((await draft('Ubiquitous')).getByText('Latin')).toBeVisible();
});

test('a draft saved from the note form with another deck and title shows them, and the model is told', async () => {
  model(() => [{ ...ubiquitous, deckId: null }], 'Drafted.');
  await openStudyAi();
  await send('Add the word ubiquitous');
  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));
  await editorPage();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Ubiquitous (adj.)');
  await fireEvent.press(form().getByRole('button', { name: 'Deck: Ungrouped' }));
  await fireEvent.press(form().getByRole('button', { name: 'Words' }));
  const save = form().getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
  await fireEvent.press(save);

  const card = await draft('Ubiquitous (adj.)');
  expect(card.getByText('Saved · first review tomorrow')).toBeVisible();
  expect(card.getByText('Words')).toBeVisible();
  expect(card.queryByText('Not in a deck')).toBeNull();
  model(() => [], 'Yes.');
  await send('Is it in a deck?');
  await screen.findByText('Yes.');
  expect(toldModel()).toContainEqual(expect.stringContaining('saved it as the note "Ubiquitous (adj.)" in the deck "Words"'));
});

test('a draft with a cloze shows the cloze with its blanks hidden', async () => {
  model(() => [{ title: 'Sanguine', content: 'Hopeful.', cloze: { text: 'A {{sanguine}} person stays hopeful.' } }]);
  await openStudyAi();

  await send('Add the word sanguine');

  expect((await draft('Sanguine')).getByText('A _____ person stays hopeful.')).toBeVisible();
});

test('a draft shows the markdown of its text and its card formatted', async () => {
  model(() => [
    {
      title: 'Force',
      content: 'Newton’s **second** law:\n\n| Symbol | Unit |\n| --- | --- |\n| $F$ | newton |',
      flashcard: { front: 'What is *force*?', back: '$$F = ma$$', hint: 'Has $m$ in it' },
    },
  ]);
  await openStudyAi();

  await send('Add force');

  const card = await draft('Force');
  expect(await card.findByRole('img', { name: 'F = ma' })).toBeVisible();
  expect(card.getByRole('img', { name: 'F' })).toBeVisible();
  expect(card.getByRole('img', { name: 'm' })).toBeVisible();
  expect(card.getAllByRole('columnheader')).toHaveLength(2);
  expect(card.getByText('second')).toBeVisible();
  expect(card.getByText('force')).toHaveStyle({ fontStyle: 'italic' });
  expect(card.queryByText(/\*|\||\$/)).toBeNull();
});

test.each([
  ['a table', '| A | B |\n| --- | --- |\n| Y | Z |', ['A', 'B', 'Y', 'Z']],
  ['a nested list', '- A\n  - B', ['•', 'A', '◦', 'B']],
])('a draft shows a hint that is %s as one', async (_, hint, shown) => {
  model(() => [{ ...ubiquitous, flashcard: { ...ubiquitous.flashcard, hint } }]);
  await openStudyAi();

  await send('Add the word ubiquitous');

  const card = await draft('Ubiquitous');
  expect(card.getByText('Hint:')).toBeVisible();
  for (const text of shown) expect(card.getByText(text)).toBeVisible();
});

test('a draft with a cloze that opens a line with a blank keeps it, and its formula', async () => {
  model(() => [{ title: 'Force', content: 'Force.', cloze: { text: '{{Force}}\n\nis $F = ma$, in {{newtons}}.' } }]);
  await openStudyAi();

  await send('Add force');

  const card = await draft('Force');
  expect(await card.findByRole('img', { name: 'F = ma' })).toBeVisible();
  expect(card.getByText('_____')).toBeVisible();
  expect(card.getByText(/^is .*_____\.$/)).toBeVisible();
});

test('Save saves the draft as a note, due tomorrow, and the draft shows it is saved', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Save' }));

  expect(await (await draft('Ubiquitous')).findByText('Saved · first review tomorrow')).toBeVisible();
  const card = await draft('Ubiquitous');
  expect(card.queryByRole('button', { name: 'Save' })).toBeNull();
  expect(card.getByRole('button', { name: 'Undo' })).toBeVisible();
  const saved = notes().find((note) => note.id !== 'n-old')!;
  expect(saved).toMatchObject({
    title: 'Ubiquitous',
    content: '*Adjective.* Found everywhere at once.',
    topicId: 'd-words',
    captureMethod: 'studyAi',
    tags: ['vocab'],
    flashcard: { front: 'What does "ubiquitous" mean?', back: 'Found everywhere', hint: '' },
    studyAiCard: { flashcard: { front: 'What does "ubiquitous" mean?', back: 'Found everywhere', hint: '' } },
  });
  const due = new Date(saved.reviewData.nextReviewDate).getTime() - Date.now();
  expect(due).toBeGreaterThan(23 * 60 * 60 * 1000);
  expect(due).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
});

test('Undo takes a saved draft back out of the notes, and it can be saved again', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Save' }));

  await fireEvent.press(await (await draft('Ubiquitous')).findByRole('button', { name: 'Undo' }));

  expect(await (await draft('Ubiquitous')).findByRole('button', { name: 'Save' })).toBeEnabled();
  expect(screen.queryByText('Saved · first review tomorrow')).toBeNull();
  expect(notes().map((note) => note.id)).toEqual(['n-old']);
});

test('Remove sets a draft aside, saving nothing, Undo brings it back, and the model is told what the user did', async () => {
  model(() => [ubiquitous], 'Done.');
  await openStudyAi();
  await send('Add the word ubiquitous');

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Remove' }));

  expect(await (await draft('Ubiquitous')).findByText('Removed')).toBeVisible();
  expect((await draft('Ubiquitous')).queryByRole('button', { name: 'Save' })).toBeNull();
  expect(notes().map((note) => note.id)).toEqual(['n-old']);
  model(() => [], 'Removed it.');
  await send('Thanks');
  await screen.findByText('Removed it.');
  expect(toldModel()).toEqual([
    'Add the word ubiquitous',
    expect.stringMatching(/^\[Draft "Ubiquitous" \(id: [^)]+\): the user removed it\]$/),
    'Thanks',
  ]);

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Undo' }));
  expect(await (await draft('Ubiquitous')).findByRole('button', { name: 'Save' })).toBeEnabled();
});

test('a request for several things gets one draft for each, and Save all saves every one', async () => {
  model(() => [word('Ephemeral'), word('Laconic'), word('Sanguine')], 'Here are three drafts.');
  await openStudyAi();

  await send('Add these: ephemeral, laconic, sanguine');

  await screen.findByText('Here are three drafts.');
  expect(drafts('Ephemeral')).toHaveLength(1);
  expect(drafts('Laconic')).toHaveLength(1);
  expect(drafts('Sanguine')).toHaveLength(1);
  expect(notes()).toHaveLength(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Save all' }));

  await waitFor(() => expect(screen.getAllByText('Saved · first review tomorrow')).toHaveLength(3));
  expect(screen.queryByRole('button', { name: 'Save all' })).toBeNull();
  expect(notes().map((note) => note.title).sort()).toEqual(['Ephemeral', 'Laconic', 'Old', 'Sanguine']);
});

test('notes just saved from drafts are changed when asked for in the same conversation', async () => {
  model(() => [word('Ephemeral'), word('Laconic')]);
  await openStudyAi();
  await send('Add these: ephemeral, laconic');
  await fireEvent.press(await screen.findByRole('button', { name: 'Save all' }));
  await waitFor(() => expect(notes()).toHaveLength(3));
  await waitFor(() => expect(screen.getAllByText('Saved · first review tomorrow')).toHaveLength(2));
  // The model takes the ids from what it is told of the drafts saved.
  network.agent = ({ messages }): AgentReply => {
    if (messages.at(-1)!.role === 'tool') return { tokens: ['Tagged.'] };
    const noteIds = messages.flatMap(({ role, content }) => (role === 'user' ? (content!.match(/saved it as the note.*id is "([^"]+)"/)?.slice(1) ?? []) : []));
    return { toolCalls: [{ id: 'call_tag', name: 'bulk_update_notes', arguments: JSON.stringify({ noteIds, addTags: ['vocab'] }) }] };
  };

  await send('Tag both with vocab');

  const review = within(await screen.findByLabelText('1 change to review'));
  expect(review.getByText('Change 2 notes: add #vocab')).toBeVisible();
  await fireEvent.press(review.getByRole('button', { name: 'Apply 1 change' }));
  expect(await screen.findByLabelText('1 change applied')).toBeVisible();
  expect(notes().map((note) => note.tags)).toEqual([['vocab'], ['vocab'], ['vocab']]);
});

test('Save all saves only the drafts not yet saved or removed', async () => {
  model(() => [word('Ephemeral'), word('Laconic'), word('Sanguine')]);
  await openStudyAi();
  await send('Add these: ephemeral, laconic, sanguine');
  await fireEvent.press((await draft('Ephemeral')).getByRole('button', { name: 'Save' }));
  await (await draft('Ephemeral')).findByText('Saved · first review tomorrow');
  await fireEvent.press((await draft('Laconic')).getByRole('button', { name: 'Remove' }));
  await (await draft('Laconic')).findByText('Removed');

  await fireEvent.press(screen.getByRole('button', { name: 'Save all' }));

  expect(await (await draft('Sanguine')).findByText('Saved · first review tomorrow')).toBeVisible();
  expect(notes().map((note) => note.title).sort()).toEqual(['Ephemeral', 'Old', 'Sanguine']);
  expect(screen.queryByRole('button', { name: 'Save all' })).toBeNull();
});

test('Edit opens the note form filled in with the draft, and its Save saves the note as edited', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));

  await editorPage();
  expect(screen.getByRole('header', { name: 'New note' })).toBeVisible();
  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Ubiquitous');
  expect(editorText()).toBe('Adjective. Found everywhere at once.');
  expect(screen.getByRole('button', { name: 'Deck: Words' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Remove tag vocab' })).toBeVisible();
  expect(within(screen.getByRole('button', { name: 'Edit flashcard' })).getByText('What does "ubiquitous" mean?')).toBeVisible();
  expect(notes()).toHaveLength(1);

  await fireEvent.changeText(screen.getByLabelText('Title'), 'Ubiquitous (adj.)');
  const save = form().getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
  await fireEvent.press(save);

  expect(await (await draft('Ubiquitous (adj.)')).findByText('Saved · first review tomorrow')).toBeVisible();
  expect(screen.queryByRole('header', { name: 'New note' })).toBeNull();
  expect(notes().find((note) => note.id !== 'n-old')).toMatchObject({ title: 'Ubiquitous (adj.)', topicId: 'd-words' });
});

test('a draft whose card is edited before it is saved keeps the card as Study AI wrote it beside the person’s', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));
  await editorPage();

  await fireEvent.press(screen.getByRole('button', { name: 'Edit flashcard' }));
  await fireEvent.changeText(screen.getByLabelText('Back'), 'Seen all over');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  const save = form().getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
  await fireEvent.press(save);

  expect(await (await draft('Ubiquitous')).findByText('Saved · first review tomorrow')).toBeVisible();
  expect(notes().find((note) => note.id !== 'n-old')).toMatchObject({
    flashcard: { back: 'Seen all over' },
    studyAiCard: { flashcard: { back: 'Found everywhere' } },
  });
});

test('the note form opened by Edit closes back to the draft, saving nothing', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));
  await editorPage();

  await fireEvent.press(form().getByRole('button', { name: 'Close' }));

  expect(await (await draft('Ubiquitous')).findByRole('button', { name: 'Save' })).toBeEnabled();
  expect(screen.queryByRole('header', { name: 'New note' })).toBeNull();
  expect(screen).toHavePathname('/study-ai');
  expect(notes()).toHaveLength(1);
});

test('the next message changes a draft, and the reply shows it updated, in place of the earlier version', async () => {
  model((message, ids) =>
    message === 'Make it simpler' ? [{ ...ubiquitous, content: 'Everywhere.', replaces: ids[0] }] : [ubiquitous],
  );
  await openStudyAi();
  await send('Add the word ubiquitous');
  await draft('Ubiquitous');

  await send('Make it simpler');

  await waitFor(() => expect(drafts('Ubiquitous')).toHaveLength(2));
  const [earlier, updated] = drafts('Ubiquitous').map((card) => within(card));
  expect(updated.getByText('Everywhere.')).toBeVisible();
  expect(updated.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(earlier.getByText('Changed in a later reply')).toBeVisible();
  expect(earlier.queryByRole('button', { name: 'Save' })).toBeNull();
  await fireEvent.press(updated.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(notes().find((note) => note.id !== 'n-old')).toMatchObject({ content: 'Everywhere.' }));
});

test('a draft can’t be saved or changed while a reply is on its way', async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  model((message) => (message === 'Add the word ubiquitous' ? [ubiquitous] : []));
  await openStudyAi();
  await send('Add the word ubiquitous');
  await draft('Ubiquitous');
  model(() => [], 'Anything else?', held);

  await send('Thanks');
  await screen.findByText('Anything else?');

  const card = await draft('Ubiquitous');
  expect(card.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(card.getByRole('button', { name: 'Edit' })).toBeDisabled();
  expect(card.getByRole('button', { name: 'Remove' })).toBeDisabled();
  await act(async () => release());
  await waitFor(() => expect(card.getByRole('button', { name: 'Save' })).toBeEnabled());
});

test('a draft that can’t be saved says so, and can be saved again', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  db.run(sql`create trigger full_disk before insert on content begin select raise(fail, 'database or disk is full'); end`);

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Save' }));

  expect(await screen.findByText('Memory Lab couldn’t save this draft. Try again.')).toBeVisible();
  expect(notes()).toHaveLength(1);
  db.run(sql`drop trigger full_disk`);
  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Save' }));
  expect(await (await draft('Ubiquitous')).findByText('Saved · first review tomorrow')).toBeVisible();
  expect(notes()).toHaveLength(2);
});

const field = () => screen.getByLabelText('Message').props.value as string;

test('links in the note form Edit opens stay text, as the form covers any note they could open', async () => {
  model(() => [ubiquitous]);
  network.nearest = () => ['n-old'];
  await openStudyAi();
  await send('Add the word ubiquitous');
  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));
  const page = await editorPage();
  await fireEvent.press(await form().findByRole('button', { name: 'Link Old' }, { timeout: 10_000 }));
  expect(await form().findByLabelText('Linked to Old')).toBeVisible();
  const link = page.document.querySelector('.ProseMirror .note-link')!;

  expect(page.getComputedStyle(link).color).toBe(page.getComputedStyle(link.closest('p')!).color);
  expect(form().queryByRole('link', { name: 'Linked to Old' })).toBeNull();
  await act(async () => {
    link.dispatchEvent(new page.MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  expect(screen).toHavePathname('/study-ai');
});

test('dictation in the note form Edit opens writes into the form only, not the message field', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));
  await editorPage();

  await fireEvent.press(form().getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Seen in every home.'));
  await fireEvent.press(form().getByRole('button', { name: 'Stop' }));

  await waitFor(() => expect(editorText()).toContain('Seen in every home.'));
  await fireEvent.press(form().getByRole('button', { name: 'Close' }));
  expect(field()).toBe('');
});

test('Edit stops dictating a message, keeping what was heard in the message field', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  await draft('Ubiquitous');
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Make it simpler'));

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));
  await editorPage();

  expect(speech.listening).toBe(false);
  expect(editorText()).toBe('Adjective. Found everywhere at once.');
  await fireEvent.press(form().getByRole('button', { name: 'Close' }));
  expect(field()).toBe('Make it simpler');
});

test('dictation in the note form waits for the message’s dictation to end, then writes into the form only', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  await draft('Ubiquitous');
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Make it simpler'));
  let end!: () => void;
  speech.endHeld = new Promise((resolve) => (end = resolve));

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));
  await editorPage();
  await fireEvent.press(form().getByRole('button', { name: 'Dictate' }));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(speech.startedWith).toHaveLength(1);
  speech.endHeld = undefined;
  await act(async () => end());
  await waitFor(() => expect(speech.startedWith).toHaveLength(2));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Seen in every home.'));
  await fireEvent.press(form().getByRole('button', { name: 'Stop' }));

  await waitFor(() => expect(editorText()).toContain('Seen in every home.'));
  await fireEvent.press(form().getByRole('button', { name: 'Close' }));
  expect(field()).toBe('Make it simpler');
});

test('dictation in the note form says so when the message’s dictation hasn’t ended, and leaves the message’s to stop', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  await draft('Ubiquitous');
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('Make it simpler'));
  let end!: () => void;
  speech.endHeld = new Promise((resolve) => (end = resolve));

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));
  await editorPage();
  await fireEvent.press(form().getByRole('button', { name: 'Dictate' }));

  expect(await form().findByText('Dictation is still finishing. Try again.', {}, { timeout: 5000 })).toBeVisible();
  expect(speech.startedWith).toHaveLength(1);
  speech.endHeld = undefined;
  await act(async () => end());
  await fireEvent.press(form().getByRole('button', { name: 'Close' }));
  expect(screen.getByRole('button', { name: 'Dictate' })).toBeEnabled();
  expect(field()).toBe('Make it simpler');
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
}, 20000);

// Jest lays nothing out, so the test says when the conversation's height changes.
async function conversationGrows() {
  let node = screen.getByLabelText('Conversation');
  while (node.type !== 'RCTScrollView') node = node.parent!;
  await fireEvent(node, 'contentSizeChange', 390, Math.random() * 5000);
}

test('a draft saved or removed keeps the conversation where it is, and a new reply scrolls to the end', async () => {
  const scrolled = jest.spyOn(ScrollView.prototype, 'scrollToEnd');
  model(() => [word('Ephemeral'), word('Laconic')]);
  await openStudyAi();
  await send('Add these: ephemeral, laconic');
  await draft('Laconic');
  await conversationGrows();
  scrolled.mockClear();

  await fireEvent.press((await draft('Ephemeral')).getByRole('button', { name: 'Remove' }));
  await (await draft('Ephemeral')).findByText('Removed');
  await conversationGrows();
  await fireEvent.press((await draft('Laconic')).getByRole('button', { name: 'Save' }));
  await (await draft('Laconic')).findByText('Saved · first review tomorrow');
  await conversationGrows();

  expect(scrolled).not.toHaveBeenCalled();
  model(() => [], 'Anything else?');
  await send('Thanks');
  await screen.findByText('Anything else?');
  await conversationGrows();
  expect(scrolled).toHaveBeenCalled();
  scrolled.mockRestore();
});

test('a saved draft shows it is saved, and can’t be saved twice, when the thread can’t be read back', async () => {
  model(() => [ubiquitous]);
  await openStudyAi();
  await send('Add the word ubiquitous');
  await draft('Ubiquitous');
  // Each change the thread keeps leaves it unreadable.
  db.run(sql`create trigger unreadable after update on content when new.content_type = 'thread'
    begin update content set document = json_set(document, '$.checkpoint', 'unreadable') where user_id = new.user_id and id = new.id; end`);

  await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Save' }));

  expect(await (await draft('Ubiquitous')).findByText('Saved · first review tomorrow')).toBeVisible();
  expect((await draft('Ubiquitous')).queryByRole('button', { name: 'Save' })).toBeNull();
  expect(notes()).toHaveLength(2);
});

test('an earlier conversation chosen shows its drafts as saved, removed or still to save', async () => {
  model(() => [word('Ephemeral'), word('Laconic'), word('Sanguine')]);
  network.model = (preset) => (preset === 'thread-title' ? 'Three words' : '');
  await openStudyAi();
  await send('Add these: ephemeral, laconic, sanguine');
  await fireEvent.press((await draft('Ephemeral')).getByRole('button', { name: 'Save' }));
  await (await draft('Ephemeral')).findByText('Saved · first review tomorrow');
  await fireEvent.press((await draft('Laconic')).getByRole('button', { name: 'Remove' }));
  await (await draft('Laconic')).findByText('Removed');
  await screen.findByRole('button', { name: 'Three words' });
  await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]);
  await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
  await screen.findByText('What do you want to ask or remember?');

  await fireEvent.press(screen.getByRole('button', { name: 'Study AI' }));
  await fireEvent.press(within(await screen.findByLabelText('Earlier conversations')).getByRole('button', { name: /^Three words/ }));

  expect(await (await draft('Ephemeral')).findByText('Saved · first review tomorrow')).toBeVisible();
  expect((await draft('Laconic')).getByText('Removed')).toBeVisible();
  expect((await draft('Sanguine')).getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Save all' })).toBeEnabled();
});

describe('a draft saved or put back as the app closes', () => {
  async function draftTwo() {
    model(() => [word('Ephemeral'), word('Laconic')]);
    network.model = (preset) => (preset === 'thread-title' ? 'Two words' : '');
    await openStudyAi();
    await send('Add these: ephemeral, laconic');
    await draft('Laconic');
    await screen.findByRole('button', { name: 'Two words' });
  }

  async function reopen() {
    await killApp(db);
    db.run(sql`drop trigger closing`);
    db.run(sql`drop trigger if exists closing_rest`);
    await renderRouter('./src/app', { initialUrl: '/' });
    jest.useRealTimers();
    await fireEvent.press(screen.getByRole('button', { name: 'New note' }));
    // A draft left while it was being edited opens its conversation again.
    await waitFor(() => expect(screen.queryByText('What do you want to ask or remember?') ?? drafts('Laconic')[0]).toBeTruthy());
    if (drafts('Laconic').length === 0) {
      await fireEvent.press(screen.getByRole('button', { name: 'Study AI' }));
      await fireEvent.press(within(await screen.findByLabelText('Earlier conversations')).getByRole('button', { name: /^Two words/ }));
    }
    await draft('Laconic');
  }

  // Nothing is changed or added after the first note, as if the app had closed then.
  const closeOnceSaved = () => {
    db.run(sql`create trigger closing before update on content begin select raise(fail, 'the app closed'); end`);
    db.run(sql`create trigger closing_rest before insert on content when exists (select 1 from content where title_lower like 'ephemeral%')
      begin select raise(fail, 'the app closed'); end`);
  };

  const titles = () => notes().map((note) => note.title).sort();

  test('shows as saved when its conversation opens again, and Save all saves only the rest', async () => {
    await draftTwo();
    closeOnceSaved();
    await fireEvent.press(screen.getByRole('button', { name: 'Save all' }));
    await waitFor(() => expect(titles()).toEqual(['Ephemeral', 'Old']));

    await reopen();

    expect((await draft('Ephemeral')).getByText('Saved · first review tomorrow')).toBeVisible();
    expect((await draft('Ephemeral')).queryByRole('button', { name: 'Save' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Save all' }));
    await (await draft('Laconic')).findByText('Saved · first review tomorrow');
    expect(titles()).toEqual(['Ephemeral', 'Laconic', 'Old']);
  });

  test('can still be undone, and saved again once', async () => {
    await draftTwo();
    closeOnceSaved();
    await fireEvent.press((await draft('Ephemeral')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(titles()).toEqual(['Ephemeral', 'Old']));
    await reopen();

    await fireEvent.press((await draft('Ephemeral')).getByRole('button', { name: 'Undo' }));

    const save = await (await draft('Ephemeral')).findByRole('button', { name: 'Save' });
    expect(titles()).toEqual(['Old']);
    await fireEvent.press(save);
    await (await draft('Ephemeral')).findByText('Saved · first review tomorrow');
    expect(titles()).toEqual(['Ephemeral', 'Old']);
  });

  test('shows as the note it was edited to', async () => {
    await draftTwo();
    await fireEvent.press((await draft('Ephemeral')).getByRole('button', { name: 'Edit' }));
    await editorPage();
    await fireEvent.changeText(screen.getByLabelText('Title'), 'Ephemeral (adj.)');
    const save = form().getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
    closeOnceSaved();
    await fireEvent.press(save);
    expect(await (await draft('Ephemeral (adj.)')).findByText('Saved · first review tomorrow')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('header', { name: 'New note' })).toBeNull());
    expect(titles()).toEqual(['Ephemeral (adj.)', 'Old']);

    await reopen();

    expect((await draft('Ephemeral (adj.)')).getByText('Saved · first review tomorrow')).toBeVisible();
    expect(screen.queryByRole('header', { name: 'New note' })).toBeNull();
    expect(titles()).toEqual(['Ephemeral (adj.)', 'Old']);
  });

  test('still shows as saved when the app closed before Undo took its note back', async () => {
    await draftTwo();
    await fireEvent.press((await draft('Ephemeral')).getByRole('button', { name: 'Save' }));
    await (await draft('Ephemeral')).findByText('Saved · first review tomorrow');
    // The conversation changes once, to say the draft was put back, and nothing is changed after that.
    db.run(sql`create table if not exists closed (closed)`);
    db.run(sql`delete from closed`);
    db.run(sql`create trigger closing before update on content when new.content_type = 'note' or exists (select 1 from closed)
      begin select raise(fail, 'the app closed'); end`);
    db.run(sql`create trigger closing_rest after update on content when new.content_type = 'thread' begin insert into closed values (1); end`);
    await fireEvent.press((await draft('Ephemeral')).getByRole('button', { name: 'Undo' }));
    await screen.findByText('Memory Lab couldn’t change this draft. Try again.');

    await reopen();

    expect(titles()).toEqual(['Ephemeral', 'Old']);
    expect((await draft('Ephemeral')).queryByRole('button', { name: 'Save' })).toBeNull();
    await fireEvent.press((await draft('Ephemeral')).getByRole('button', { name: 'Undo' }));
    await (await draft('Ephemeral')).findByRole('button', { name: 'Save' });
    expect(titles()).toEqual(['Old']);
  });
});

describe('a draft saved on another device as its conversation is open here', () => {
  async function savedElsewhere() {
    const told = asked.at(-1)!.messages.find((message) => message.role === 'tool')!;
    const draftId = JSON.parse(told.content!).id as string;
    await act(async () => void createDocument(db, { id: 'n-elsewhere', userId: user.id, contentType: 'note', title: 'Ubiquitous, from my tablet', content: 'Everywhere.', draftId }));
  }

  const titles = () => notes().map((note) => note.title).sort();

  async function edit() {
    await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Edit' }));
    await editorPage();
    await fireEvent.changeText(screen.getByLabelText('Title'), 'Ubiquitous, from my phone');
  }

  beforeEach(async () => {
    model(() => [ubiquitous]);
    await openStudyAi();
    await send('Add the word ubiquitous');
    await draft('Ubiquitous');
  });

  test('isn’t made a second note by Save, and shows the one it has', async () => {
    await savedElsewhere();

    await fireEvent.press((await draft('Ubiquitous')).getByRole('button', { name: 'Save' }));

    expect(await (await draft('Ubiquitous, from my tablet')).findByText('Saved · first review tomorrow')).toBeVisible();
    expect(titles()).toEqual(['Old', 'Ubiquitous, from my tablet']);
  });

  test('keeps both notes when it was edited here, so neither’s writing is lost', async () => {
    await edit();
    await savedElsewhere();
    const save = form().getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });

    await fireEvent.press(save);

    await waitFor(() => expect(titles()).toEqual(['Old', 'Ubiquitous, from my phone', 'Ubiquitous, from my tablet']));
  });

  test('keeps the edits not yet saved here once the app is closed', async () => {
    await edit();
    await savedElsewhere();

    await killApp(db);
    await renderRouter('./src/app', { initialUrl: '/' });
    jest.useRealTimers();
    await fireEvent.press(screen.getByRole('button', { name: 'New note' }));

    await screen.findByRole('header', { name: 'New note' });
    await editorPage();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Ubiquitous, from my phone');
  });
});

test('the conversation chosen from the list scrolls to its end', async () => {
  const scrolled = jest.spyOn(ScrollView.prototype, 'scrollToEnd');
  model(() => [ubiquitous]);
  network.model = (preset) => (preset === 'thread-title' ? 'The word ubiquitous' : '');
  await openStudyAi();
  await send('Add the word ubiquitous');
  await draft('Ubiquitous');
  await conversationGrows();
  const title = await screen.findByRole('button', { name: 'The word ubiquitous' });

  await fireEvent.press(title);
  await fireEvent.press(within(await screen.findByLabelText('Earlier conversations')).getByRole('button', { name: /^The word ubiquitous/ }));
  await draft('Ubiquitous');
  scrolled.mockClear();
  await conversationGrows();

  expect(scrolled).toHaveBeenCalled();
  scrolled.mockRestore();
});

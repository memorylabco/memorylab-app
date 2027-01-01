import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import { createDocument, createNote, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { openAppDatabase } from './storage/appDatabase';
import { editorPage, editorText, selectInEditor, tapEditor, typeAtCursor } from './test/editorPage';
import { acceptIdToken, network, setOffline, user } from './test/fakes';
import { openReport, reportDialog, sendReport } from './test/report';
import { signedIn } from './test/signedIn';

let db: Database;

const first = 'The matrix holds the enzymes.';
const note = `${first} The inner membrane folds.`;

type Asked = { context: string; selected: string; request: string; sentence?: string };

const asked: Asked[] = [];

// The content API's writing-assistant preset, which reads the parts of its one message in this order. For part of a
// sentence, the message ends with the sentence's text, with [gap] in its place.
function answering(answer: (request: Asked) => string) {
  network.model = (preset, prompt) => {
    const parts = /^Context:\n([\s\S]*)\n\nSelected text:\n([\s\S]*)\n\nRequest: ([\s\S]*?)(\n\nThe selected text is part of a sentence[\s\S]*)?$/.exec(prompt);
    if (preset !== 'writing-assistant' || !parts) throw new Error(`The writing assistant can't read ${preset}: ${prompt}`);
    const sentence = parts[4]?.split('\n').find((line) => line.includes('[gap]') && !line.endsWith(':'));
    const request = { context: parts[1], selected: parts[2], request: parts[3], ...(sentence && { sentence }) };
    asked.push(request);
    return answer(request);
  };
}

beforeEach(async () => {
  asked.length = 0;
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createNote(db, user.id, 'mito', { title: 'Mitochondria', content: note, tags: [], topicId: null });
  answering(() => 'The matrix has enzymes.');
});

async function open(text = note) {
  updateDocument(db, user.id, 'mito', { content: text });
  await renderRouter('./src/app', { initialUrl: '/note/mito' });
  await editorPage();
  await tapEditor();
}

const askAi = () => screen.getByRole('button', { name: 'Ask AI' });
const panel = () => within(screen.getByTestId('ask-ai'));
const press = (name: string) => fireEvent.press(panel().getByRole('button', { name }));

async function ask(selected: string) {
  await selectInEditor(selected);
  await waitFor(() => expect(askAi()).toBeEnabled());
  await fireEvent.press(askAi());
  await screen.findByTestId('ask-ai');
}

async function answered(text: string) {
  expect(await panel().findByText(text)).toBeVisible();
  await waitFor(() => expect(panel().getByRole('button', { name: 'Replace' })).toBeEnabled());
}

async function saved() {
  const save = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled());
  await fireEvent.press(save);
  await waitFor(() => expect(screen).not.toHavePathname('/note/mito'));
  return getDocument(db, user.id, 'mito')?.content;
}

test('Ask AI is off until text is selected, then rewrites it, showing the rewrite before Replace puts it in', async () => {
  await open();
  expect(askAi()).toBeDisabled();

  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');

  expect(asked).toEqual([{ context: `Mitochondria\n\n${note}`, selected: first, request: 'Simplify this, keeping what it means.' }]);
  expect(editorText()).toBe(note);
  await press('Replace');
  await waitFor(() => expect(screen.queryByTestId('ask-ai')).toBeNull());
  expect(await saved()).toBe('The matrix has enzymes. The inner membrane folds.');
});

test.each([
  ['Make a list', 'Turn this into a list, one item per line.'],
  ['Fix grammar', 'Fix the grammar and spelling.'],
  ['Expand', 'Expand on this with a sentence or two more.'],
])('%s asks for just that', async (name, request) => {
  await open();
  await ask(first);

  await press(name);

  await answered('The matrix has enzymes.');
  expect(asked.map((sent) => sent.request)).toEqual([request]);
});

test('a word is rewritten to fit the sentence it is in', async () => {
  answering(({ sentence, request }) =>
    sentence === 'The [gap] of water across a membrane.' && request === 'Expand on this with a few more words.'
      ? 'net movement'
      : 'The movement of water across a membrane, which needs no energy.',
  );
  await open('- The movement of water across a membrane.\n- It needs no energy.');
  await ask('movement');

  await press('Expand');
  await answered('net movement');
  await press('Replace');

  expect(await saved()).toBe('- The net movement of water across a membrane.\n- It needs no energy.');
});

test('Make a list of part of a sentence lists only that part', async () => {
  const prompts: string[] = [];
  answering(() => '- enzymes\n- ribosomes');
  const model = network.model!;
  network.model = (preset, prompt) => {
    prompts.push(prompt);
    return model(preset, prompt);
  };
  await open('The matrix holds enzymes and ribosomes');
  await ask('enzymes and ribosomes');

  await press('Make a list');
  await answered('enzymes');

  expect(prompts[0]).toContain('List only what the selected text itself says');
  await press('Replace');
  expect(await saved()).toBe('The matrix holds\n\n- enzymes\n- ribosomes');
});

test('a request of the person’s own is asked as typed', async () => {
  await open();
  await ask(first);
  const field = panel().getByLabelText('Ask AI to change the selection');

  await fireEvent.changeText(field, '  ');
  await fireEvent(field, 'submitEditing');
  await fireEvent.changeText(field, 'Put it in Spanish');
  await fireEvent(field, 'submitEditing');

  await answered('The matrix has enzymes.');
  expect(asked.map((sent) => sent.request)).toEqual(['Put it in Spanish']);
});

test('Make a list shows and puts in a bulleted list, without the marks the AI wrote', async () => {
  answering(() => '* Matrix\n* Enzymes');
  await open(first);
  await ask(first);

  await press('Make a list');
  await answered('Matrix');
  expect(panel().getByText('Enzymes')).toBeVisible();
  await press('Replace');

  expect(await saved()).toBe('- Matrix\n- Enzymes');
});

test('Insert below puts the rewrite under the paragraph, and leaves the selection as it was', async () => {
  await open();
  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');

  await press('Insert below');

  expect(await screen.findByText('Added the AI version below')).toBeVisible();
  expect(await saved()).toBe(`${note}\n\nThe matrix has enzymes.`);
});

test('Try again asks the same again, and its answer takes the place of the last', async () => {
  const answers = ['First try.', 'Second try.'];
  answering(() => answers.shift()!);
  await open();
  await ask(first);
  await press('Expand');
  await answered('First try.');

  await press('Try again');

  await answered('Second try.');
  expect(panel().queryByText('First try.')).toBeNull();
  expect(asked[1]).toEqual(asked[0]);
});

test('Discard closes the rewrite and changes nothing', async () => {
  await open();
  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');

  await press('Discard');

  expect(screen.queryByTestId('ask-ai')).toBeNull();
  expect(editorText()).toBe(note);
  expect(screen.queryByText('Replaced with the AI version')).toBeNull();
});

test('Undo puts the text back, links and all', async () => {
  const linked = 'The matrix feeds the [[krebs|Krebs cycle]] and **folds**.';
  answering(() => 'Shorter.');
  await open(linked);
  await selectInEditor('The matrix');
  await ask('matrix feeds the ');
  await press('Simplify');
  await answered('Shorter.');
  await press('Replace');
  expect(await screen.findByText('Replaced with the AI version')).toBeVisible();
  await waitFor(() => expect(editorText()).toBe('The Shorter. [[Krebs cycle]] and folds.'));

  await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));

  await waitFor(() => expect(screen.queryByText('Replaced with the AI version')).toBeNull());
  await typeAtCursor('matrix feeds the ');
  expect(await saved()).toBe(linked);
});

test('Undo is offered only until the note is next written in, so it takes back nothing else', async () => {
  await open();
  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');
  await press('Replace');
  await screen.findByRole('button', { name: 'Undo' });

  await typeAtCursor('!');

  await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
  expect(await saved()).toBe('The matrix has enzymes.! The inner membrane folds.');
});

test('Undo is still offered after asking about other text and discarding that', async () => {
  await open();
  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');
  await press('Replace');
  await screen.findByRole('button', { name: 'Undo' });

  await ask('The inner membrane folds.');
  await press('Close Ask AI');
  await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));

  await waitFor(() => expect(editorText()).toBe(note));
});

test('it says which links a rewrite leaves out, and keeps the links whose text it keeps', async () => {
  answering(() => 'It feeds the Krebs cycle.');
  await open('See [[atp|ATP yield]] and [a paper](https://example.com), then the [[krebs|Krebs cycle]].');
  await selectAll();

  await press('Simplify');
  await answered('It feeds the Krebs cycle.');

  expect(panel().getByText('Leaves out the links to ATP yield and a paper.')).toBeVisible();
  await press('Replace');
  expect(await saved()).toBe('It feeds the [[krebs|Krebs cycle]].');
});

async function selectAll() {
  const page = await editorPage();
  const { editor } = page.document.querySelector('.ProseMirror') as unknown as { editor: { commands: { selectAll(): void } } };
  await act(async () => editor.commands.selectAll());
  await waitFor(() => expect(askAi()).toBeEnabled());
  await fireEvent.press(askAi());
  await screen.findByTestId('ask-ai');
}

async function askFor(request: string) {
  const field = panel().getByLabelText('Ask AI to change the selection');
  await fireEvent.changeText(field, request);
  await fireEvent(field, 'submitEditing');
}

test('a table the AI makes of text shows, and is saved as a table', async () => {
  const table = '| War | Years |\n| --- | --- |\n| First | 264-241 BC |';
  answering(() => table);
  await open('First war, 264-241 BC');
  await ask('First war, 264-241 BC');

  await askFor('Turn this into a table');
  await answered(table);
  await press('Replace');

  expect(await saved()).toBe(table);
});

test('a table the AI changes is saved as changed, and it says which of its links that leaves out', async () => {
  const before = '| War | Years |\n| --- | --- |\n| [[first|First]] | 264 |\n| [Second](https://example.com) | 218 |\n| [[third|Third]] | 149 |';
  const after = '| War | Start |\n| --- | --- |\n| [[first|First]] | 264 BC |\n| Second | 218 BC |';
  answering(({ selected }) => {
    if (selected !== `Rome fought.\n\n${before}\n\nRome won.`) throw new Error(`Asked about ${selected}`);
    return `Rome fought wars.\n\n${after}\n\nRome won.`;
  });
  await open(`Rome fought.\n\n${before}\n\nRome won.`);
  await selectAll();

  await askFor('Say BC, and drop the third');
  await answered(`Rome fought wars.\n\n${after}\n\nRome won.`);
  expect(panel().getByText('Leaves out the links to Second and Third.')).toBeVisible();
  await press('Replace');

  expect(await saved()).toBe(`Rome fought wars.\n\n${after}\n\nRome won.`);
});

const wars = '| War | Years |\n| --- | --- |\n| [[first|First]] | 264 |\n| [Second](https://example.com) | 218 |\n| [[third|Third]] | 149 |';

test('it says which links are lost from a table selected on its own', async () => {
  const shorter = '| War | Years |\n| --- | --- |\n| [[first|First]] | 264 BC |\n| Second | 218 BC |';
  answering(() => shorter);
  await open(`${wars}\n\nRome won.`);
  await selectInEditor('| War', '149 |');
  await waitFor(() => expect(askAi()).toBeEnabled());
  await fireEvent.press(askAi());
  await screen.findByTestId('ask-ai');

  await askFor('Say BC, and drop the third');
  await answered(shorter);

  expect(asked[0].selected).toBe(wars);
  expect(panel().getByText('Leaves out the links to Second and Third.')).toBeVisible();
  await press('Replace');
  expect(await saved()).toBe(`${shorter}\n\nRome won.`);
});

test('it says which links go with a table a rewrite leaves out whole', async () => {
  answering(() => 'Rome fought, and won the [[first|First]].');
  await open(`Rome fought.\n\n${wars}\n\nRome won.`);
  await selectAll();

  await press('Simplify');
  await answered('Rome fought, and won the [[first|First]].');

  // Brackets the AI writes outside a table go in as text.
  expect(panel().getByText('Leaves out the links to First, Second and Third, and the table of War and Years.')).toBeVisible();
});

test('a rewrite goes where its text is now, though the note was written in above it', async () => {
  await open(`Notes\n\n${note}`);
  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');

  await tapEditor('Notes');
  await typeAtCursor(' on cells');
  await press('Replace');

  expect(await saved()).toBe('Notes on cells\n\nThe matrix has enzymes. The inner membrane folds.');
});

test('a rewrite of text changed since is not put in, and says why', async () => {
  await open();
  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');
  await tapEditor('The matrix');
  await typeAtCursor(' also');

  await press('Replace');

  expect(await panel().findByText('This text changed after you asked. Select it again, and tap Ask AI.')).toBeVisible();
  expect(panel().getByRole('button', { name: 'Replace' })).toBeDisabled();
  expect(editorText()).toBe(note.replace('The matrix', 'The matrix also'));
});

test('an answer that fails says so, and can be tried again', async () => {
  network.modelFails = true;
  await open();
  await ask(first);
  await press('Simplify');
  expect(await panel().findByText('The AI couldn’t answer that. Try again.')).toBeVisible();

  network.modelFails = false;
  await press('Try again');

  await answered('The matrix has enzymes.');
});

test('it is off while offline, and a request the connection drops on ends without an error', async () => {
  await open();
  await ask(first);
  let release!: () => void;
  network.held = new Promise((resolve) => (release = resolve));
  await press('Simplify');
  expect(await panel().findByText('Writing…')).toBeVisible();

  await act(async () => setOffline(true));

  expect(await panel().findByText('You’re offline, so AI is paused. It comes back when you reconnect.')).toBeVisible();
  expect(panel().queryByText('Writing…')).toBeNull();
  expect(panel().queryByRole('alert')).toBeNull();
  expect(panel().getByRole('button', { name: 'Simplify' })).toBeDisabled();
  expect(askAi()).toBeDisabled();
  await act(async () => release());
  expect(panel().queryByText('The matrix has enzymes.')).toBeNull();
});

test('text in a new note can be rewritten too', async () => {
  await renderRouter('./src/app', { initialUrl: '/capture' });
  await editorPage();
  await tapEditor();
  await typeAtCursor(note);

  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');
  await press('Replace');

  await waitFor(() => expect(editorText()).toBe('The matrix has enzymes. The inner membrane folds.'));
});

test('text of a note opened for editing while revising can be rewritten too', async () => {
  createDocument(db, {
    id: 'due',
    userId: user.id,
    contentType: 'note',
    title: 'Due',
    content: note,
    reviewData: { nextReviewDate: '2020-01-01T00:00:00.000Z' },
  });
  await renderRouter('./src/app', { initialUrl: '/revision?note=due&card=recall' });
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit note' }));
  await editorPage();
  await tapEditor();

  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');
  await press('Replace');

  await waitFor(() => expect(editorText()).toBe('The matrix has enzymes. The inner membrane folds.'));
});

test('a rewrite is reported with what was asked for but not the text selected, and can then still be put in', async () => {
  await open();
  await ask(first);
  const field = panel().getByLabelText('Ask AI to change the selection');
  await fireEvent.changeText(field, 'Put it simply');
  await fireEvent(field, 'submitEditing');
  await answered('The matrix has enzymes.');
  await fireEvent.changeText(field, 'Something not asked yet');

  await openReport('Report rewrite');
  expect(reportDialog().getByText(/this rewrite, what you asked for and anything you write here/)).toBeVisible();
  expect(reportDialog().getByText(/can repeat some of your note\. No other part of it is sent/)).toBeVisible();
  expect(reportDialog().getByText('Put it simply')).toBeVisible();
  expect(reportDialog().getByText('The matrix has enzymes.')).toBeVisible();
  await sendReport();

  expect(network.reports).toEqual([{ kind: 'rewrite', answer: 'The matrix has enzymes.', message: 'Put it simply' }]);
  await press('Replace');
  await waitFor(() => expect(screen.queryByTestId('ask-ai')).toBeNull());
  expect(await saved()).toBe('The matrix has enzymes. The inner membrane folds.');
});

test('a rewrite asked for with a button is reported with the button’s name', async () => {
  await open();
  await ask(first);
  await press('Simplify');
  await answered('The matrix has enzymes.');

  await openReport('Report rewrite');
  await sendReport();

  expect(network.reports).toEqual([{ kind: 'rewrite', answer: 'The matrix has enzymes.', message: 'Simplify' }]);
});

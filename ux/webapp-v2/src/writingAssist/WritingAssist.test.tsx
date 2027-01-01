import { createDocument, createNote, getDocument, type Database } from '@memorylab/storage';
import { getSchema, type Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeFirebase } from '../test/fakeFirebase';
import { revisionApp } from '../revision/test/revisionApp';
import { closeApps, openApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';
import { fakeWritingAssist, type WritingRequest } from './test/fakeWritingAssist';

// Saves wait for a pause in typing.
const saved = { timeout: 4000 };

let online = true;

beforeEach(() => {
  localStorage.clear();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});

afterEach(() => {
  closeApps();
  vi.restoreAllMocks();
});

function setOnline(value: boolean) {
  online = value;
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  });
}

function signedInId(firebase: FakeFirebase): string {
  let id = '';
  firebase.onUserChanged((user) => (id = user?.id ?? ''))();
  return id;
}

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...blocks: unknown[]) => ({ type: 'doc', content: blocks });

const simplified = (request: WritingRequest) => (request.selected === 'The matrix holds the enzymes.' ? 'The matrix has enzymes.' : 'Shorter.');

function open(path: string, seed: (db: Database, userId: string) => void, answer: (request: WritingRequest) => string = simplified) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  const userId = signedInId(firebase);
  const { db, storage, sent, ...control } = testStorage();
  seed(db, userId);
  const ai = fakeWritingAssist(firebase, answer);
  openApp(path, firebase, storage);
  const updatesTo = (id: string) => sent.filter((write) => write.args[1] === id).length;
  return { ai, db, userId, document: (id: string) => getDocument(db, userId, id), updatesTo, ...control };
}

const aNote = (content: string, title = 'Mitochondria') => (db: Database, userId: string) =>
  createNote(db, userId, 'n1', { title, content, tags: [], topicId: null });

const aPage = (content: unknown) => (db: Database, userId: string) =>
  createDocument(db, { id: 'p1', userId, contentType: 'page', title: 'Spanish verbs', content });

const noteEditor = () => screen.findByRole('textbox', { name: 'Note' });
const pageEditor = () => screen.findByRole('textbox', { name: 'Page' });
const prompt = () => screen.findByRole('dialog', { name: 'Ask AI about the selected text' });
const queryPrompt = () => screen.queryByRole('dialog', { name: 'Ask AI about the selected text' });
const draftTexts = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith('memorylab-draft/'))
    .map((key) => (JSON.parse(localStorage.getItem(key)!) as { text: { content: string } }).text.content);

function textNodeWith(body: HTMLElement, text: string) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.textContent!.includes(text)) return node;
  }
  throw new Error(`No text node holds “${text}”`);
}

// jsdom lays out no text, so a selection is made as a drag across the text would leave it. A browser tells the editor
// of it in a task of its own, which a key pressed straight after can come before.
async function select(body: HTMLElement, text: string, { told = true } = {}) {
  const user = userEvent.setup();
  await user.click(body);
  const node = textNodeWith(body, text);
  const start = node.textContent!.indexOf(text);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + text.length);
  act(() => {
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    if (told) document.dispatchEvent(new Event('selectionchange'));
  });
  return user;
}

function caretAfter(body: HTMLElement, text: string) {
  const node = textNodeWith(body, text);
  act(() => {
    getSelection()!.collapse(node, node.textContent!.indexOf(text) + text.length);
    document.dispatchEvent(new Event('selectionchange'));
  });
}

// Selects a whole block, across the formatting in it, as a drag from its start to its end would.
async function selectBlock(block: Element) {
  const user = userEvent.setup();
  await user.click(block);
  const range = document.createRange();
  range.selectNodeContents(block);
  act(() => {
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  return user;
}

// Selects from the start of one text node to the end of another, as a drag across them would.
async function selectAcross(body: HTMLElement, first: string, last: string) {
  const user = userEvent.setup();
  await user.click(body);
  const range = document.createRange();
  range.setStart(textNodeWith(body, first), 0);
  const end = textNodeWith(body, last);
  range.setEnd(end, end.textContent!.length);
  act(() => {
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  return user;
}

/** Selects the cells from one holding `first` to one holding `last`, as dragging over them does. */
async function selectCells(body: HTMLElement, first: string, last: string) {
  const user = userEvent.setup();
  await user.click(body);
  const { editor } = body as HTMLElement & { editor: Editor };
  const { CellSelection } = await import('@tiptap/pm/tables');
  const cell = (text: string) => {
    let at = -1;
    editor.state.doc.descendants((node, pos) => void (/^table(Header|Cell)$/.test(node.type.name) && node.textContent === text && (at = pos)));
    return at;
  };
  act(() => editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cell(first), cell(last)))));
  return user;
}

const pressAsk = (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Control>}j{/Control}');

async function askToSimplify(body: HTMLElement, text: string) {
  const user = await select(body, text);
  await pressAsk(user);
  await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));
  return user;
}

// Selects from the start of `first` to the end of `last`, each part of its text node.
async function selectFrom(body: HTMLElement, first: string, last: string) {
  const user = userEvent.setup();
  await user.click(body);
  const [start, end] = [textNodeWith(body, first), textNodeWith(body, last)];
  const range = document.createRange();
  range.setStart(start, start.textContent!.indexOf(first));
  range.setEnd(end, end.textContent!.indexOf(last) + last.length);
  act(() => {
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  return user;
}

const answerShown = async (text: string | RegExp) => expect(await within(await prompt()).findByText(text)).toBeInTheDocument();

describe('⌘J on a selection', () => {
  it('opens the prompt, and asks the AI about the selected text with the note around it', async () => {
    const app = open('/notes/n1', aNote('Cristae fold the membrane. The matrix holds the enzymes.'));
    const body = await noteEditor();

    const user = await select(body, 'The matrix holds the enzymes.');
    await pressAsk(user);

    expect(within(await prompt()).getByRole('textbox', { name: 'Ask AI to change the selection' })).toHaveFocus();
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));
    await answerShown('The matrix has enzymes.');
    expect(app.ai.sent).toEqual([
      {
        context: expect.stringContaining('Cristae fold the membrane.'),
        selected: 'The matrix holds the enzymes.',
        request: expect.stringMatching(/simpl/i),
      },
    ]);
    expect(app.ai.sent[0]!.context).toContain('Mitochondria');
  });

  it('asks what is typed in the prompt', async () => {
    const app = open('/notes/n1', aNote('The matrix holds the enzymes.'));
    const user = await select(await noteEditor(), 'matrix');
    await pressAsk(user);

    await user.type(within(await prompt()).getByRole('textbox', { name: 'Ask AI to change the selection' }), 'Translate it to Spanish{Enter}');

    await answerShown('Shorter.');
    expect(app.ai.sent.map((request) => [request.selected, request.request])).toEqual([['matrix', 'Translate it to Spanish']]);
  });

  it('takes Enter and Escape that end an input method’s composition as part of it', async () => {
    const app = open('/notes/n1', aNote('The matrix holds the enzymes.'));
    const user = await select(await noteEditor(), 'matrix');
    await pressAsk(user);
    const field = within(await prompt()).getByRole('textbox', { name: 'Ask AI to change the selection' });
    await user.type(field, 'かんたんに');

    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(field, { key: 'Escape', isComposing: true });

    expect(queryPrompt()).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(app.ai.sent).toEqual([]);
  });

  it('leaves ⌘J to the browser, and opens nothing, when no text is selected', async () => {
    const app = open('/notes/n1', aNote('The matrix holds the enzymes.'));
    const body = await noteEditor();
    await userEvent.setup().click(body);
    caretAfter(body, 'matrix');

    const notPrevented = fireEvent.keyDown(body, { key: 'j', code: 'KeyJ', ctrlKey: true });

    expect(notPrevented).toBe(true);
    expect(queryPrompt()).not.toBeInTheDocument();
    expect(app.ai.sent).toEqual([]);
  });

  it('takes ⌘J from the browser when text is selected', async () => {
    open('/notes/n1', aNote('The matrix holds the enzymes.'));
    const body = await noteEditor();
    await select(body, 'matrix');

    const notPrevented = fireEvent.keyDown(body, { key: 'j', code: 'KeyJ', ctrlKey: true });

    expect(notPrevented).toBe(false);
    expect(await prompt()).toBeInTheDocument();
  });

  it('asks about text selected the moment before, which the browser has yet to tell the editor of', async () => {
    const app = open('/notes/n1', aNote('Cristae fold the membrane. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const user = await select(body, 'The matrix holds the enzymes.', { told: false });

    fireEvent.keyDown(body, { key: 'j', code: 'KeyJ', ctrlKey: true });
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));

    await answerShown('The matrix has enzymes.');
    expect(app.ai.sent.map((request) => request.selected)).toEqual(['The matrix holds the enzymes.']);
  });
});

describe('a selection that is part of a sentence', () => {
  const ask = async (app: ReturnType<typeof open>, action: string, selectIn: (body: HTMLElement) => Promise<ReturnType<typeof userEvent.setup>>) => {
    const user = await selectIn(await noteEditor());
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: action }));
    await waitFor(() => expect(app.ai.sent).toHaveLength(1));
    return user;
  };
  const replace = async (user: ReturnType<typeof userEvent.setup>) => {
    const button = within(await prompt()).getByRole('button', { name: 'Replace' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
  };
  const line = (text: string) => (body: HTMLElement) => select(body, text);

  it('is rewritten to fit the words around it', async () => {
    const app = open('/notes/n1', aNote('- The movement of water across a membrane.\n- It needs no energy.'), ({ sentence }) =>
      sentence === 'The [gap] of water across a membrane.' ? 'net movement' : 'The movement of water across a membrane, which needs no energy.',
    );

    await replace(await ask(app, 'Expand', line('movement')));

    await waitFor(() => expect(app.document('n1')?.content).toBe('- The net movement of water across a membrane.\n- It needs no energy.'), saved);
  });

  it.each([
    ['its first word', 'Cells rely on it. So do we.', line('Cells'), '[gap] rely on it. So do we.'],
    ['a phrase at its end, without the full stop', 'Cells rely on it. So do we.', line('do we'), 'Cells rely on it. So [gap].'],
    ['its last words, with the full stop', 'Cells rely on it.', line('on it.'), 'Cells rely [gap]'],
    ['all of it but the full stop', 'Cells rely on it. So do we.', line('Cells rely on it'), '[gap]. So do we.'],
    ['the end of one sentence and the start of the next', 'Cells rely on it. So do we.', line('on it. So'), 'Cells rely [gap] do we.'],
    ['a word in a sentence over two lines', 'Cells rely\\\non it daily.', line('it'), 'on [gap] daily.'],
    ['a word in a table’s cell', '| Cell | Needs |\n| --- | --- |\n| Root hair | much water |', line('hair'), 'Root [gap]'],
    ['words across two paragraphs', 'Cells rely on it.\n\nSo do we.', (body: HTMLElement) => selectFrom(body, 'on it', 'So'), 'Cells rely [gap] do we.'],
  ])('is asked about with the text around it: %s', async (_, markdown, selectIn, sentence) => {
    const app = open('/notes/n1', aNote(markdown));

    await ask(app, 'Simplify', selectIn);

    expect(app.ai.sent[0]!.sentence).toBe(sentence);
  });

  it.each([
    ['one sentence of several', 'Cells rely on it. So do we. Plants too.', line('So do we.')],
    ['a quoted sentence', 'He said so. “Cells rely on it.” So do we.', line('“Cells rely on it.”')],
    ['two sentences', 'Cells rely on it. So do we. Plants too.', line('Cells rely on it. So do we.')],
    ['a list item with no full stop', '- Cells rely on it\n- So do we', line('So do we')],
    ['a table’s whole cell', '| Cell | Needs |\n| --- | --- |\n| Root hair | much water |', line('Root hair')],
    ['code', '```\nlet x = 1\n```', line('x')],
  ])('is not what this is, so it is asked about as it was: %s', async (_, markdown, selectIn) => {
    const app = open('/notes/n1', aNote(markdown));

    await ask(app, 'Expand', selectIn);

    expect(app.ai.sent[0]).toMatchObject({ request: 'Expand on this with a sentence or two more.' });
    expect(app.ai.sent[0]!.sentence).toBeUndefined();
  });

  it('is not expanded by whole sentences', async () => {
    const app = open('/notes/n1', aNote('Cells rely on it.'));

    await ask(app, 'Expand', line('rely'));

    expect(app.ai.sent[0]!.request).toBe('Expand on this by adding a few words that describe it, six at most.');
  });

  it('keeps the spaces selected around it', async () => {
    const app = open('/notes/n1', aNote('The matrix holds the enzymes.'), () => 'keeps');

    await replace(await ask(app, 'Simplify', line(' holds ')));

    await waitFor(() => expect(app.document('n1')?.content).toBe('The matrix keeps the enzymes.'), saved);
  });

  it.each([
    ['a comma', 'When prices rise, firms make more.', 'rise', 'rise as demand grows,', 'When prices rise as demand grows, firms make more.'],
    ['a full stop', 'Firms make more.', 'more', 'more of it.', 'Firms make more of it.'],
    ['the dot of a shortened word', 'They need sugar, and salt.', 'sugar', 'sugar etc.', 'They need sugar etc., and salt.'],
  ])('does not double the punctuation after it: %s', async (_, markdown, selected, answer, expected) => {
    const app = open('/notes/n1', aNote(markdown), () => answer);

    await replace(await ask(app, 'Expand', line(selected)));

    await waitFor(() => expect(app.document('n1')?.content).toBe(expected), saved);
  });
});

describe('applying the answer to a note', () => {
  it('replaces the selection, and saves markdown that opens again exactly as it showed', async () => {
    const markdown = '## Matrix\n\n- one\n- two\n\n**Cristae** fold. The matrix holds the enzymes.';
    const app = open('/notes/n1', aNote(markdown), () => 'It holds *enzymes* and [DNA] <here>.');
    const body = await noteEditor();

    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('It holds *enzymes* and [DNA] <here>.');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    expect(queryPrompt()).not.toBeInTheDocument();
    expect(body.querySelector(':scope > p')).toHaveTextContent('Cristae fold. It holds *enzymes* and [DNA] <here>.');
    await waitFor(() => expect(app.document('n1')?.content).toContain('It holds'), saved);
    const stored = String(app.document('n1')!.content);
    expect(stored.startsWith('## Matrix\n\n- one\n- two\n\n**Cristae** fold. It holds ')).toBe(true);

    closeApps();
    const reopened = open('/notes/n1', (db, userId) => createNote(db, userId, 'n1', { title: 'Mitochondria', content: stored, tags: [], topicId: null }));
    const again = await noteEditor();
    expect(again.querySelector('h2')).toHaveTextContent('Matrix');
    expect(again.querySelector(':scope > p strong')).toHaveTextContent('Cristae');
    expect(again.querySelector(':scope > p')).toHaveTextContent('Cristae fold. It holds *enzymes* and [DNA] <here>.');
    expect(again.querySelectorAll('li')).toHaveLength(2);
    // Opening it writes nothing back.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(reopened.updatesTo('n1')).toBe(0);
  });

  it('replaces where the selection was, though the note was written in elsewhere since', async () => {
    const app = open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes. The end.'));
    const body = await noteEditor();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');

    await user.click(body);
    caretAfter(body, 'Cristae');
    await user.keyboard(' really');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    expect(body).toHaveTextContent('Cristae really fold. The matrix has enzymes. The end.');
    await waitFor(() => expect(app.document('n1')?.content).toBe('Cristae really fold. The matrix has enzymes. The end.'), saved);
  });

  it('replaces with ⌘↵ from the prompt', async () => {
    open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');

    await user.keyboard('{Control>}{Enter}{/Control}');

    expect(body).toHaveTextContent('Cristae fold. The matrix has enzymes.');
  });

  it('inserts the answer as a paragraph below the selection’s, leaving the selection as it was', async () => {
    const app = open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.\n\nThe end.'));
    const body = await noteEditor();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');

    await user.click(within(await prompt()).getByRole('button', { name: 'Insert below' }));

    await waitFor(
      () => expect(app.document('n1')?.content).toBe('Cristae fold. The matrix holds the enzymes.\n\nThe matrix has enzymes.\n\nThe end.'),
      saved,
    );
  });

  it('puts an answer of several lines in as paragraphs', async () => {
    const app = open('/notes/n1', aNote('Before. The matrix holds the enzymes. After.'), () => 'First line.\nSecond line.');
    const body = await noteEditor();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown(/First line\./);

    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('Before. First line.\n\nSecond line. After.'), saved);
  });

  it('is one step for the editor’s Undo, as typing is', async () => {
    const app = open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));
    expect(body).toHaveTextContent('Cristae fold. The matrix has enzymes.');

    await user.click(body);
    await user.keyboard('{Control>}z{/Control}');

    expect(body).toHaveTextContent('Cristae fold. The matrix holds the enzymes.');
    await waitFor(() => expect(app.document('n1')?.content).toBe('Cristae fold. The matrix holds the enzymes.'), saved);
  });

  it('keeps typing straight after Replace a step of its own for Undo', async () => {
    open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await user.keyboard('!');
    expect(body).toHaveTextContent('Cristae fold. The matrix has enzymes.!');
    await user.keyboard('{Control>}z{/Control}');
    expect(body).toHaveTextContent('Cristae fold. The matrix has enzymes.');
    await user.keyboard('{Control>}z{/Control}');
    expect(body).toHaveTextContent('Cristae fold. The matrix holds the enzymes.');
  });

  it('puts the selection back with the toast’s Undo', async () => {
    open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    const toast = (await screen.findByText('Replaced with the AI version')).closest('.ml-toast') as HTMLElement;
    await user.click(within(toast).getByRole('button', { name: 'Undo' }));

    expect(body).toHaveTextContent('Cristae fold. The matrix holds the enzymes.');
  });

  it('keeps a draft of the replaced text until storage has it', async () => {
    const app = open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');
    app.holdReplies();

    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(draftTexts()).toEqual(['Cristae fold. The matrix has enzymes.']), saved);
  });
});

describe('Make a list', () => {
  async function makeAList(markdown: string, selected: string, answer: string) {
    const app = open('/notes/n1', aNote(markdown), () => answer);
    const body = await noteEditor();
    const user = await select(body, selected);
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Make a list' }));
    await within(await prompt()).findAllByRole('listitem');
    return { app, user };
  }

  it.each([
    ['dashes', '- Cristae fold\n- The matrix holds enzymes'],
    ['stars', '* Cristae fold\n* The matrix holds enzymes'],
    ['numbers', '1. Cristae fold\n2. The matrix holds enzymes'],
    ['no markers', 'Cristae fold\nThe matrix holds enzymes'],
  ])('puts its answer in as a bulleted list, one item per line, from lines with %s', async (_, answer) => {
    const { app, user } = await makeAList('Cristae fold. The matrix holds the enzymes.', 'Cristae fold. The matrix holds the enzymes.', answer);

    const items = within(await prompt()).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['Cristae fold', 'The matrix holds enzymes']);
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('- Cristae fold\n- The matrix holds enzymes'), saved);
  }, 15000);

  it('puts the paragraph back with the toast’s Undo', async () => {
    const { app, user } = await makeAList('Cristae fold. The matrix holds the enzymes.', 'Cristae fold. The matrix holds the enzymes.', '- Cristae\n- Matrix');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(app.document('n1')?.content).toBe('- Cristae\n- Matrix'), saved);

    const toast = (await screen.findByText('Replaced with the AI version')).closest('.ml-toast') as HTMLElement;
    await user.click(within(toast).getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('Cristae fold. The matrix holds the enzymes.'), saved);
  }, 15000);

  it('keeps a note link whose text an item keeps', async () => {
    const app = open('/notes/n1', aNote('Go [[n2|ATP]] now.'), () => '- ATP is made\n- Now');
    const user = await selectBlock((await noteEditor()).querySelector(':scope > p')!);
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Make a list' }));
    await within(await prompt()).findAllByRole('listitem');

    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('- [[n2|ATP]] is made\n- Now'), saved);
  }, 15000);

  it.each([
    ['a heading', '## Foo bar baz', 'Foo bar baz'],
    ['a code block', '```js\nlet a = 1\n```', 'let a = 1'],
  ])('puts in a list over the text of %s, and the toast’s Undo puts it back as it was', async (_, markdown, selected) => {
    const { app, user } = await makeAList(markdown, selected, '- One\n- Two');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(app.document('n1')?.content).toBe('- One\n- Two'), saved);

    const toast = (await screen.findByText('Replaced with the AI version')).closest('.ml-toast') as HTMLElement;
    await user.click(within(toast).getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(markdown), saved);
  }, 15000);

  it.each([
    ['a numbered list', '1. Foo\n2. Bar'],
    ['a bulleted list', '- Foo\n- Bar'],
  ])('puts in a list over all the items of %s', async (_, markdown) => {
    const app = open('/notes/n1', aNote(markdown), () => '- One\n- Two');
    const body = await noteEditor();
    const user = await selectAcross(body, 'Foo', 'Bar');
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Make a list' }));
    await within(await prompt()).findAllByRole('listitem');

    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('- One\n- Two'), saved);
  }, 15000);

  it.each([
    ['the start of a paragraph', 'Foo bar baz', 'Foo bar', '- One\n- Two\n\n baz'],
    ['the start of a code block', '```js\nlet a = 1\n```', 'let a', '- One\n- Two\n\n```js\n = 1\n```'],
    ['one item of a numbered list', '1. Foo\n2. Bar', 'Foo', '- One\n- Two\n\n1. Bar'],
  ])('puts in a list over %s, leaving no empty block before it', async (_, markdown, selected, expected) => {
    const { app, user } = await makeAList(markdown, selected, '- One\n- Two');

    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(expected), saved);
  }, 15000);

  it('puts in a list over a bulleted list from its first item to part of its second, as one list', async () => {
    const app = open('/notes/n1', aNote('- Foo\n- Bar'), () => '- One\n- Two');
    const body = await noteEditor();
    const user = await selectAcross(body, 'Foo', 'Foo');
    act(() => {
      const range = getSelection()!.getRangeAt(0);
      range.setEnd(textNodeWith(body, 'Bar'), 2);
      document.dispatchEvent(new Event('selectionchange'));
    });
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Make a list' }));
    await within(await prompt()).findAllByRole('listitem');

    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('- One\n- Two\n- r'), saved);
    const toast = (await screen.findByText('Replaced with the AI version')).closest('.ml-toast') as HTMLElement;
    await user.click(within(toast).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(app.document('n1')?.content).toBe('- Foo\n- Bar'), saved);
  }, 20000);

  it('says before Replace which links its items leave out, though a line’s marker repeats a link’s text', async () => {
    const app = open('/notes/n1', aNote('See [[n2|1]] here.'), () => '1. Alpha\n2. Beta');
    const user = await selectBlock((await noteEditor()).querySelector(':scope > p')!);
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Make a list' }));
    await within(await prompt()).findAllByRole('listitem');

    expect(within(await prompt()).getByText('Leaves out the link to 1.')).toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(app.document('n1')?.content).toBe('- Alpha\n- Beta'), saved);
  }, 15000);

  it('keeps a link its first item keeps in a selection that starts in a code block, and says nothing is left out', async () => {
    const app = open('/notes/n1', aNote('```\na\n```\n\nUse [[n2|ATP]] here.'), () => '- Use [[ATP]] here.\n- More');
    const user = await selectAcross(await noteEditor(), 'a', 'here.');
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Make a list' }));
    await within(await prompt()).findAllByRole('listitem');

    expect(within(await prompt()).queryByText(/leaves out/i)).not.toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(app.document('n1')?.content).toBe('- Use [[n2|ATP]] here.\n- More'), saved);
  }, 15000);

  it('inserts its answer below the selection’s paragraph as a bulleted list', async () => {
    const { app, user } = await makeAList('Cristae fold.\n\nThe end.', 'Cristae fold.', '- Cristae\n- Folds');

    await user.click(within(await prompt()).getByRole('button', { name: 'Insert below' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('Cristae fold.\n\n- Cristae\n- Folds\n\nThe end.'), saved);
  }, 15000);
});

describe('the toolbar’s Ask AI', () => {
  const askButton = async () => within(await screen.findByRole('toolbar', { name: 'Formatting' })).getByRole('button', { name: /^Ask AI/ });

  it('shows its shortcut, and is off until text is selected', async () => {
    open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    await noteEditor();

    const button = await askButton();
    expect(button).toHaveTextContent('Ctrl J');
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Select some text first');
  });

  it('opens the prompt on the selected text, as the shortcut does', async () => {
    const app = open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const user = await select(body, 'The matrix holds the enzymes.');

    await waitFor(async () => expect(await askButton()).toBeEnabled());
    await user.click(await askButton());
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));

    await answerShown('The matrix has enzymes.');
    expect(app.ai.sent[0]!.selected).toBe('The matrix holds the enzymes.');
  });

  it('is off offline, and says why', async () => {
    open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    await select(body, 'The matrix holds the enzymes.');

    setOnline(false);

    await waitFor(async () => expect(await askButton()).toBeDisabled());
    expect(await askButton()).toHaveAttribute('title', 'Ask AI needs a connection');
  });

  it('opens the prompt on a page', async () => {
    const app = open('/pages/p1', aPage(doc(paragraph('Ser is for traits. The matrix holds the enzymes.'))));
    const body = await pageEditor();
    const user = await select(body, 'The matrix holds the enzymes.');

    await waitFor(async () => expect(await askButton()).toBeEnabled());
    await user.click(await askButton());
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));

    await answerShown('The matrix has enzymes.');
    expect(app.ai.sent[0]!.selected).toBe('The matrix holds the enzymes.');
  });

  it('opens the prompt in the revision session’s edit panel', async () => {
    const app = revisionApp();
    fakeWritingAssist(app.firebase, simplified);
    const id = app.note({ title: 'Mitochondria', content: 'Cristae fold. The matrix holds the enzymes.' });
    app.open(`/revision/session?notes=${id}`);
    await screen.findByText(/^\d+ of \d+$/);
    await userEvent.setup().keyboard('e');
    const panel = await screen.findByRole('dialog', { name: 'Edit note' });
    const body = await within(panel).findByRole('textbox', { name: 'Note' });
    const user = await select(body, 'The matrix holds the enzymes.');

    const button = within(within(panel).getByRole('toolbar', { name: 'Formatting' })).getByRole('button', { name: /^Ask AI/ });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);

    expect(await prompt()).toBeInTheDocument();
  });
});

describe('the links and formatting in a rewritten selection', () => {
  const linked = 'Cristae fold. [[n2|The electron transport chain]] runs on the [inner membrane](https://example.com/membrane), **fast**.';

  async function rewrite(answer: string) {
    const app = open('/notes/n1', aNote(linked), () => answer);
    const body = await noteEditor();
    const user = await selectBlock(body.querySelector(':scope > p')!);
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));
    await answerShown(answer);
    return { app, body, user };
  }

  it.each([
    ['in its brackets', 'Folded cristae. [[The electron transport chain]] runs on the inner membrane, fast.'],
    ['without its brackets', 'Folded cristae. The electron transport chain runs on the inner membrane, fast.'],
  ])('keeps each link and its formatting whose text the answer keeps, %s', async (_, answer) => {
    const { app, user } = await rewrite(answer);

    expect(within(await prompt()).queryByText(/leaves out/i)).not.toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(
      () =>
        expect(app.document('n1')?.content).toBe(
          'Folded cristae. [[n2|The electron transport chain]] runs on the [inner membrane](https://example.com/membrane), **fast**.',
        ),
      saved,
    );
  });

  it('says before Replace which links the answer leaves out, and leaves them out', async () => {
    const { app, user } = await rewrite('Cristae fold, and the chain runs fast.');

    const dialog = await prompt();
    expect(within(dialog).getByText('Leaves out the links to The electron transport chain and inner membrane.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('Cristae fold, and the chain runs **fast**.'), saved);
  });

  it('links no note the selection didn’t link to', async () => {
    const { app, user } = await rewrite('Cristae fold. [[Glycolysis]] runs first.');

    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('Cristae fold. \\[\\[Glycolysis\\]\\] runs first.'), saved);
  });
});

describe('the note links in a rewritten selection', () => {
  async function rewriteNote(markdown: string, answer: string, selectIn: (body: HTMLElement) => Promise<ReturnType<typeof userEvent.setup>>) {
    const app = open('/notes/n1', aNote(markdown), () => answer);
    const body = await noteEditor();
    const user = await selectIn(body);
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));
    const lastLine = answer.split('\n').at(-1)!;
    await answerShown(lastLine === answer ? answer : new RegExp(lastLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    return { app, user };
  }

  const wholeBlock = (body: HTMLElement) => selectBlock(body.querySelector(':scope > p')!);


  it.each([
    ['beside formatting the answer leaves out', '**Read** [[n2|The chain]]', wholeBlock, '[[The chain]] works.', '[[n2|The chain]] works.'],
    ['when a shorter link’s text is inside it', 'Go [[n2|ATP]] and [[n3|ATP synthase]]', wholeBlock, 'ATP synthase uses ATP.', '[[n3|ATP synthase]] uses [[n2|ATP]].'],
    ['with formatting inside it', 'Go [[n2|The **big** chain]]', wholeBlock, 'See [[The big chain]].', 'See [[n2|The **big** chain]].'],
    [
      'selected up to its last letter',
      'Read [[n2|The chain]]',
      (body: HTMLElement) => selectAcross(body, 'Read', 'The chain'),
      'See [[The chain]].',
      'See [[n2|The chain]].',
    ],
    [
      'selected from its first letter',
      'Read [[n2|The chain]] now',
      (body: HTMLElement) => selectAcross(body, 'The chain', 'The chain'),
      'The chain itself',
      'Read [[n2|The chain]] itself now',
    ],
  ])('keeps a link the answer keeps, %s', async (_, markdown, selectIn, answer, expected) => {
    const { app, user } = await rewriteNote(markdown, answer, selectIn);

    expect(within(await prompt()).queryByText(/leaves out/i)).not.toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(expected), saved);
  }, 15000);

  it('keeps a link the answer keeps in a selection that starts in a code block', async () => {
    const markdown = '```\na\n```\n\nUse [[n2|ATP]] here.';
    const selectIn = (body: HTMLElement) => selectAcross(body, 'a', 'here.');
    const { app, user } = await rewriteNote(markdown, 'b\nUse [[ATP]] now.', selectIn);

    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('```\nb\n```\n\nUse [[n2|ATP]] now.'), saved);
  }, 15000);

  it('says before Replace that a link the answer puts on its first line goes into the code block the selection starts in', async () => {
    await rewriteNote('```\na\n```\n\nUse [[n2|ATP]] here.', 'Use [[ATP]] here.', (body) => selectAcross(body, 'a', 'here.'));

    expect(within(await prompt()).getByText('Leaves out the link to ATP.')).toBeInTheDocument();
  });

  it('leaves out a web link selected whole whose text the answer drops, and says so', async () => {
    const { app, user } = await rewriteNote('[ATP](https://example.com)', 'Glycolysis occurs.', wholeBlock);

    expect(within(await prompt()).getByText('Leaves out the link to ATP.')).toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('Glycolysis occurs.'), saved);
  }, 15000);

  it('keeps text rewritten inside a web link in the link', async () => {
    const { app, user } = await rewriteNote('See [the ATP synthase](https://example.com) here', 'ADP', (body) => select(body, 'ATP'));

    expect(within(await prompt()).queryByText(/leaves out/i)).not.toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('See [the ADP synthase](https://example.com) here'), saved);
  }, 15000);

  it.each([
    ['a link whose text sits inside a longer link the answer keeps', 'Go [[n2|ATP]] and [[n3|ATP synthase]]', '[[ATP synthase]] works.', 'ATP'],
    ['a link whose text sits only inside brackets the AI wrote', 'Read [[n2|ATP]]', 'See [[ATP synthase]].', 'ATP'],
    ['a link selected up to its last letter', 'Read [[n2|The chain]]', 'See it.', 'The chain'],
  ])('says before Replace that the answer leaves out %s', async (_, markdown, answer, left) => {
    const selectIn = markdown.startsWith('Read [[n2|The chain]]') ? (body: HTMLElement) => selectAcross(body, 'Read', 'The chain') : wholeBlock;
    await rewriteNote(markdown, answer, selectIn);

    expect(within(await prompt()).getByText(`Leaves out the link to ${left}.`)).toBeInTheDocument();
  });

  it('asks about a link selected in part as the whole link', async () => {
    const app = open('/notes/n1', aNote('Read [[n2|The chain]] now'));
    const user = await (async () => {
      const body = await noteEditor();
      const u = userEvent.setup();
      await u.click(body);
      const node = textNodeWith(body, 'The chain');
      const range = document.createRange();
      range.setStart(node, 4);
      range.setEnd(node, 9);
      act(() => {
        getSelection()!.removeAllRanges();
        getSelection()!.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      });
      return u;
    })();
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));

    await waitFor(() => expect(app.ai.sent[0]?.selected).toBe('[[The chain]]'));
  });
});

describe('a table in a rewritten selection', () => {
  const table = '| War | Years |\n| --- | --- |\n| First | 264-241 BC |';
  const wars = `Rome fought three wars.\n\n${table}\n\nCarthage lost.`;
  const wholeNote = (body: HTMLElement) => selectAcross(body, 'Rome', 'Carthage');

  async function rewrite(markdown: string, answer: string, selectIn: (body: HTMLElement) => ReturnType<typeof select>) {
    const app = open('/notes/n1', aNote(markdown), () => answer);
    const user = await selectIn(await noteEditor());
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));
    await waitFor(async () => expect(within(await prompt()).getByRole('button', { name: 'Replace' })).toBeEnabled());
    return { app, user };
  }

  it.each([
    ['as it was written', 'Rome fought.', table, 'Carthage lost.', table],
    ['spaced another way', 'Rome fought.', '|War|Years|\n|:--|---|\n| First | 264-241 BC |', 'Carthage lost.', table],
    ['with a cell rewritten', 'Rome fought.', '| War | Years |\n| --- | --- |\n| 1st | 264 BC |', 'It lost.', '| War | Years |\n| --- | --- |\n| 1st | 264 BC |'],
  ])('is still a table when the answer keeps it %s', async (_, before, answered, after, kept) => {
    const { app, user } = await rewrite(wars, `${before}\n\n${answered}\n\n${after}`, wholeNote);

    expect(within(await prompt()).queryByText(/leaves out/i)).not.toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(`${before}\n\n${kept}\n\n${after}`), saved);
  }, 15000);

  it.each([
    ['starts with it', `${table}\n\nCarthage lost.`, (body: HTMLElement) => selectAcross(body, 'War', 'Carthage'), `${table}\n\nIt lost.`],
    ['ends with it', `Rome fought.\n\n${table}`, (body: HTMLElement) => selectAcross(body, 'Rome', 'War'), `Rome won.\n\n${table}`],
  ])('leaves no empty paragraph beside it when the selection %s', async (_, markdown, selectIn, answer) => {
    const { app, user } = await rewrite(markdown, answer, selectIn);
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(answer), saved);
  }, 15000);

  it('says before Replace that the answer leaves it out, with any link it leaves out', async () => {
    const { app, user } = await rewrite(wars.replace('Rome', '[[n2|Rome]]'), 'Carthage lost three wars.', (body) => selectAcross(body, '[[', 'Carthage'));

    expect(within(await prompt()).getByText('Leaves out the link to Rome, and the table of War and Years.')).toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('Carthage lost three wars.'), saved);
  }, 15000);

  it('says before Replace that a list leaves it out', async () => {
    open('/notes/n1', aNote(wars), () => '- Rome fought\n- Carthage lost');
    const user = await wholeNote(await noteEditor());
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Make a list' }));
    await within(await prompt()).findAllByRole('listitem');

    expect(within(await prompt()).getByText('Leaves out the table of War and Years.')).toBeInTheDocument();
  });

  it('is asked about whole when the selection takes in part of it and text beside it', async () => {
    const partly = async (body: HTMLElement) => {
      const user = await selectAcross(body, 'War', 'Carthage');
      act(() => {
        const range = getSelection()!.getRangeAt(0);
        range.setStart(textNodeWith(body, 'War'), 1);
        document.dispatchEvent(new Event('selectionchange'));
      });
      return user;
    };
    const { app, user } = await rewrite(wars, `${table}\n\nIt lost.`, partly);
    expect(app.ai.sent.at(-1)?.selected).toBe(`${table}\n\nCarthage lost.`);
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(`Rome fought three wars.\n\n${table}\n\nIt lost.`), saved);
  }, 15000);

  it.each([
    ['another table', '| Side | Result |\n| --- | --- |\n| Rome | Won |', 'Won'],
    ['text with a bar in it', 'Rome | Carthage', 'Rome | Carthage'],
  ])('stays apart from %s right below it, which the AI is sent apart too', async (_, below, last) => {
    const app = open('/notes/n1', aNote(`Rome fought.\n\n${table}\n\n${below}`), ({ selected }) => selected.replace('fought', 'won'));
    const user = await selectAcross(await noteEditor(), 'Rome fought', last);
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));
    await waitFor(async () => expect(within(await prompt()).getByRole('button', { name: 'Replace' })).toBeEnabled());
    expect(within(await prompt()).queryByText(/leaves out/i)).not.toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(`Rome won.\n\n${table}\n\n${below}`), saved);
  }, 15000);

  it.each([
    ['ends just before it', `Hello\n\n${table}`, 'Hello', (range: Range, body: HTMLElement) => range.setEnd(textNodeWith(body, 'War'), 0), `Hi\n\n${table}`],
    ['starts just after it', `${table}\n\nHello`, 'Hello', (range: Range, body: HTMLElement) => range.setStart(textNodeWith(body, '264-241 BC'), '264-241 BC'.length), `${table}\n\nHi`],
  ])('is neither sent nor replaced when the selection %s', async (_, markdown, text, reach, expected) => {
    const selectIn = async (body: HTMLElement) => {
      const user = await select(body, text);
      act(() => {
        reach(getSelection()!.getRangeAt(0), body);
        document.dispatchEvent(new Event('selectionchange'));
      });
      return user;
    };
    const { app, user } = await rewrite(markdown, 'Hi', selectIn);
    expect(app.ai.sent.at(-1)?.selected).toBe(text);
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(expected), saved);
  }, 15000);

  it.each([
    ['whose rows have no bars', '|Name|\n|---|\nFirst\nSecond'],
    ['whose header has no bar', 'Name\n|---|\n|First|'],
  ])('goes back as it was written when the answer repeats it, for one %s', async (_, odd) => {
    const app = open('/notes/n1', aNote(`Hello\n\n${odd}\n\nend`), ({ selected }) => selected.replace('Hello', 'Hi'));
    const user = await selectAcross(await noteEditor(), 'Hello', 'end');
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));
    await waitFor(async () => expect(within(await prompt()).getByRole('button', { name: 'Replace' })).toBeEnabled());
    expect(within(await prompt()).queryByText(/leaves out/i)).not.toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(`Hi\n\n${odd}\n\nend`), saved);
  }, 15000);

  it.each([
    ['adds a row to it', table, `${table}\n| Second | 218-201 BC |`],
    ['adds a row to one whose rows have no bars', '|Name|\n|---|\nFirst', '|Name|\n|---|\nFirst\nSecond', '| Name |\n| --- |\n| First |\n| Second |'],
    ['rewrites one whose rows have no bars', '|Name|\n|---|\nFirst\nSecond', '|Name|\n|---|\nFirst\nSecond!', '| Name |\n| --- |\n| First |\n| Second! |'],
    ['rewrites one whose header has no bar', 'Name\n|---|\n|First|', 'Name\n|---|\n|First!|', '| Name |\n| --- |\n| First! |'],
  ])('is one table when the answer %s', async (_, asked, answered, kept = answered) => {
    const { app, user } = await rewrite(`Hello\n\n${asked}\n\nend`, `Hello\n\n${answered}\n\nend`, (body) => selectAcross(body, 'Hello', 'end'));
    expect(within(await prompt()).queryByText(/leaves out/i)).not.toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(`Hello\n\n${kept}\n\nend`), saved);
  }, 15000);

  it('ends where a line without bars starts, though the answer leaves out the blank line', async () => {
    const { app, user } = await rewrite(wars, `Rome fought.\n${table}\nIt lost.`, wholeNote);
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(`Rome fought.\n\n${table}\n\nIt lost.`), saved);
  }, 15000);

  it('is not replaced once a row is added to its end after it was asked about', async () => {
    const { user } = await rewrite(`Hello\n\n${table}`, 'Hi', (body) => selectAcross(body, 'Hello', 'War'));
    await user.click(within(await prompt()).getByRole('button', { name: 'Discard' }));
    const { editor } = (await noteEditor()) as HTMLElement & { editor: Editor };
    act(() => editor.view.dispatch(editor.state.tr.insertText('\n| Second | 218-201 BC |', editor.state.selection.to)));
    await user.click(await screen.findByRole('button', { name: 'Show again' }));

    expect(within(await prompt()).getByText(/This text changed after you asked/)).toBeInTheDocument();
    expect(within(await prompt()).getByRole('button', { name: 'Replace' })).toBeDisabled();
  });

  it('takes the answer as its text when the selection is inside it', async () => {
    const { app, user } = await rewrite(wars, '264 BC', (body) => select(body, '264-241 BC'));
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(wars.replace('264-241 BC', '264 BC')), saved);
  }, 15000);

  it.each([
    ['of several lines goes in as one', 'Simplify', 'The First\nPunic War', 'The First Punic War'],
    ['as a list goes in as one line', 'Make a list', '- First\n- Punic', 'First, Punic'],
  ])('takes an answer %s when the selection is inside a cell', async (_, action, answer, cell) => {
    const app = open('/notes/n1', aNote(wars), () => answer);
    const user = await select(await noteEditor(), 'First');
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: action }));
    await waitFor(async () => expect(within(await prompt()).getByRole('button', { name: 'Replace' })).toBeEnabled());
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(wars.replace('| First |', `| ${cell} |`)), saved);
  }, 15000);

  it('is asked about whole when cells are selected by dragging', async () => {
    const app = open('/notes/n1', aNote(wars), () => table.replace('First', 'I'));
    const body = (await noteEditor()) as HTMLElement & { editor: Editor };
    const { editor } = body;
    const cells: number[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'tableCell') cells.push(pos);
    });
    const { CellSelection } = await import('@tiptap/pm/tables');
    act(() => editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0]!, cells[1]!))));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Ask AI' }));
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));
    await waitFor(() => expect(app.ai.sent.at(-1)?.selected).toBe(table));
    await user.click(await within(await prompt()).findByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(wars.replace('First', 'I')), saved);
  }, 15000);

  it.each([
    ['repeats it', (text: string) => text, null, (text: string) => text],
    ['renames a column', (text: string) => text.replace('Source', 'From'), null, (text: string) => text.replace('Source', 'From')],
    [
      'drops the first row',
      (text: string) => text.replace('\n| First | here |', ''),
      'Leaves out the link to here.',
      (text: string) => text.replace('\n| First | [here](https://x.org) |', ''),
    ],
    [
      'swaps its rows',
      (text: string) => text.replace('First', 'Third').replace('Second', 'First').replace('Third', 'Second'),
      null,
      (text: string) => text.replace(/(\n\| First .*)(\n\| Second .*)/, '$2$1'),
    ],
    [
      'swaps its columns',
      (text: string) => text.replace(/\| (War|First|Second) \| (\S+) \|/g, '| $2 | $1 |'),
      null,
      () => '| Source | War |\n| ---: | --- |\n| [here](https://x.org) | First |\n| [here](https://y.org) | Second |',
    ],
    [
      'rewrites a row beside its link',
      (text: string) => text.replace('| First |', '| The first |'),
      null,
      (text: string) => text.replace('| First |', '| The first |'),
    ],
    ['drops a row', (text: string) => text.replace('\n| Second | here |', ''), 'Leaves out the link to here.', (text: string) => text.replace('\n| Second | [here](https://y.org) |', '')],
  ])('keeps its own links and how its columns are aligned when the answer %s, and says which links it leaves out', async (_, answered, says, kept) => {
    const linked = '| War | Source |\n| --- | ---: |\n| First | [here](https://x.org) |\n| Second | [here](https://y.org) |';
    const plain = '| War | Source |\n| --- | --- |\n| First | here |\n| Second | here |';
    const { app, user } = await rewrite(`Rome.\n\n${linked}\n\nEnd.`, `Rome!\n\n${answered(plain)}\n\nEnd.`, (body) => selectAcross(body, 'Rome.', 'End.'));

    if (says) expect(within(await prompt()).getByText(says)).toBeInTheDocument();
    else expect(within(await prompt()).queryByText(/leaves out/i)).not.toBeInTheDocument();
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(`Rome!\n\n${kept(linked)}\n\nEnd.`), saved);
  }, 15000);

  it('is asked about whole when the selection goes from one cell to another, and keeps the formatting of cells the answer keeps', async () => {
    const formatted = wars.replace('| First |', '| **First** |');
    const { app, user } = await rewrite(formatted, table.replace('264-241', '264'), (body) => selectCells(body, 'Years', 'First'));
    expect(app.ai.sent.at(-1)?.selected).toBe(table);
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(formatted.replace('264-241', '264')), saved);
  }, 15000);

  it('comes back with the toast’s Undo', async () => {
    const { app, user } = await rewrite(wars, 'Carthage lost three wars.', wholeNote);
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(app.document('n1')?.content).toBe('Carthage lost three wars.'), saved);

    const toast = (await screen.findByText('Replaced with the AI version')).closest('.ml-toast') as HTMLElement;
    await user.click(within(toast).getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(wars), saved);
  }, 15000);

  it('goes in as a table with Insert below', async () => {
    const { app, user } = await rewrite('Rome fought.', `The wars:\n\n${table}`, (body) => select(body, 'Rome fought.'));
    await user.click(within(await prompt()).getByRole('button', { name: 'Insert below' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe(`Rome fought.\n\nThe wars:\n\n${table}`), saved);
  }, 15000);

  it('keeps the address of a link, which the note shows as markdown too', async () => {
    const markdown = 'Rome fought.\n\n[2]: https://example.com\n\nIt won.';
    const { app, user } = await rewrite(markdown, 'Rome fought wars.\n[2]: https://example.com\nIt won.', (body) => selectAcross(body, 'Rome', 'It won'));
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('n1')?.content).toBe('Rome fought wars.\n\n[2]: https://example.com\n\nIt won.'), saved);
  }, 15000);
});

describe('applying the answer to a page', () => {
  it('replaces the selection, keeping the page in v1’s schema', async () => {
    const original = doc({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Ser' }] }, paragraph('Ser is for traits. The matrix holds the enzymes.'));
    const app = open('/pages/p1', aPage(original), () => 'Line one.\nLine two.');
    const body = await pageEditor();

    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown(/Line one\./);
    expect(app.ai.sent[0]!.context).toContain('Ser is for traits.');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    const expected = doc(
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Ser' }] },
      paragraph('Ser is for traits. Line one.'),
      paragraph('Line two.'),
    );
    await waitFor(() => expect(app.document('p1')?.content).toEqual(expected), saved);
    expect(() => getSchema([StarterKit]).nodeFromJSON(app.document('p1')!.content).check()).not.toThrow();
  });

  it('keeps a table, which a page holds as code', async () => {
    const table = { type: 'codeBlock', attrs: { language: 'markdown' }, content: [{ type: 'text', text: '| War | Years |\n| --- | --- |\n| First | 264-241 BC |' }] };
    const app = open('/pages/p1', aPage(doc(paragraph('Rome fought three wars.'), table, paragraph('Carthage lost.'))), ({ selected }) =>
      selected.replace(' three wars', '').replace('Carthage', 'It'),
    );
    const user = await selectAcross(await pageEditor(), 'Rome', 'Carthage');
    await pressAsk(user);
    await user.click(within(await prompt()).getByRole('radio', { name: 'Simplify' }));
    await waitFor(async () => expect(within(await prompt()).getByRole('button', { name: 'Replace' })).toBeEnabled());
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    await waitFor(() => expect(app.document('p1')?.content).toEqual(doc(paragraph('Rome fought.'), table, paragraph('It lost.'))), saved);
  }, 15000);
});

describe('dismissing the answer', () => {
  it('changes nothing with Discard or Escape, and saves nothing', async () => {
    const app = open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    let user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');
    await user.click(within(await prompt()).getByRole('button', { name: /Discard/ }));
    expect(queryPrompt()).not.toBeInTheDocument();

    user = await askToSimplify(body, 'Cristae fold.');
    await answerShown('Shorter.');
    await user.keyboard('{Escape}');
    expect(queryPrompt()).not.toBeInTheDocument();

    expect(body).toHaveTextContent('Cristae fold. The matrix holds the enzymes.');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(app.updatesTo('n1')).toBe(0);
    expect(draftTexts()).toEqual([]);
  });

  it('shows the discarded answer again from the toast', async () => {
    open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');
    await user.click(within(await prompt()).getByRole('button', { name: /Discard/ }));

    const toast = (await screen.findByText(/^Discarded/)).closest('.ml-toast') as HTMLElement;
    await user.click(within(toast).getByRole('button', { name: 'Show again' }));
    await answerShown('The matrix has enzymes.');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    expect(body).toHaveTextContent('Cristae fold. The matrix has enzymes.');
  });

  it('offers Show again no longer once another selection is asked about', async () => {
    open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    let user = await askToSimplify(body, 'Cristae fold.');
    await answerShown('Shorter.');
    await user.click(within(await prompt()).getByRole('button', { name: /Discard/ }));
    expect(await screen.findByRole('button', { name: 'Show again' })).toBeInTheDocument();

    user = await select(body, 'The matrix holds the enzymes.');
    await pressAsk(user);

    await prompt();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Show again' })).not.toBeInTheDocument());
  });

  it('applies nothing when the answer comes after the prompt was closed', async () => {
    const app = open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const release = app.ai.hold();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await waitFor(() => expect(app.ai.sent).toHaveLength(1));
    await user.keyboard('{Escape}');

    await act(async () => release());

    expect(app.ai.signals[0]?.aborted).toBe(true);
    expect(queryPrompt()).not.toBeInTheDocument();
    expect(screen.queryByText('The matrix has enzymes.')).not.toBeInTheDocument();
    expect(body).toHaveTextContent('Cristae fold. The matrix holds the enzymes.');
  });

  it('applies nothing when the answer comes after the note was left', async () => {
    const app = open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    const release = app.ai.hold();
    const user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await waitFor(() => expect(app.ai.sent).toHaveLength(1));

    await user.click(screen.getByRole('link', { name: 'Home' }));
    await act(async () => release());

    expect(app.ai.signals[0]?.aborted).toBe(true);
    expect(queryPrompt()).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(app.document('n1')?.content).toBe('Cristae fold. The matrix holds the enzymes.');
  });
});

describe('offline', () => {
  it('says AI is paused, and asks nothing', async () => {
    const app = open('/notes/n1', aNote('The matrix holds the enzymes.'));
    const body = await noteEditor();
    setOnline(false);

    const user = await select(body, 'matrix');
    await pressAsk(user);

    expect(await within(await prompt()).findByText(/offline/i)).toBeInTheDocument();
    expect(within(await prompt()).getByRole('textbox', { name: 'Ask AI to change the selection' })).toBeDisabled();
    expect(within(await prompt()).getByRole('radio', { name: 'Simplify' })).toBeDisabled();
    expect(app.ai.sent).toEqual([]);
  });

  it('ends a request in flight cleanly when the connection drops', async () => {
    const app = open('/notes/n1', aNote('Cristae fold. The matrix holds the enzymes.'));
    const body = await noteEditor();
    app.ai.hold();
    await askToSimplify(body, 'The matrix holds the enzymes.');
    await waitFor(() => expect(app.ai.sent).toHaveLength(1));

    setOnline(false);

    await waitFor(() => expect(app.ai.signals[0]?.aborted).toBe(true));
    expect(await within(await prompt()).findByText(/offline/i)).toBeInTheDocument();
    expect(within(await prompt()).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(await prompt()).getByRole('button', { name: 'Replace' })).toBeDisabled();
    expect(body).toHaveTextContent('Cristae fold. The matrix holds the enzymes.');
  });
});

describe('in the revision session’s edit panel', () => {
  it('replaces the selection, and Escape in the prompt leaves the panel open', async () => {
    const app = revisionApp();
    fakeWritingAssist(app.firebase, simplified);
    const id = app.note({ title: 'Mitochondria', content: 'Cristae fold. The matrix holds the enzymes.' });
    app.open(`/revision/session?notes=${id}`);
    await screen.findByText(/^\d+ of \d+$/);
    await userEvent.setup().keyboard('e');
    const panel = await screen.findByRole('dialog', { name: 'Edit note' });
    const body = await within(panel).findByRole('textbox', { name: 'Note' });

    let user = await askToSimplify(body, 'Cristae fold.');
    await answerShown('Shorter.');
    await user.keyboard('{Escape}');
    expect(queryPrompt()).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();

    user = await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');
    await user.click(within(await prompt()).getByRole('button', { name: 'Replace' }));

    expect(screen.getByRole('dialog', { name: 'Edit note' })).toBeInTheDocument();
    await waitFor(() => expect(app.stored(id)?.content).toBe('Cristae fold. The matrix has enzymes.'), saved);
  });

  it('changes nothing once Done has started waiting for the note to save', async () => {
    const app = revisionApp();
    fakeWritingAssist(app.firebase, simplified);
    const id = app.note({ title: 'Mitochondria', content: 'Cristae fold. The matrix holds the enzymes.' });
    app.open(`/revision/session?notes=${id}`);
    await screen.findByText(/^\d+ of \d+$/);
    const user = userEvent.setup();
    await user.keyboard('e');
    const panel = await screen.findByRole('dialog', { name: 'Edit note' });
    await user.type(within(panel).getByRole('textbox', { name: 'Title' }), ' structure');
    const body = await within(panel).findByRole('textbox', { name: 'Note' });
    await askToSimplify(body, 'The matrix holds the enzymes.');
    await answerShown('The matrix has enzymes.');

    const release = app.hold();
    await user.click(screen.getByRole('button', { name: /^Done · back to card/ }));
    fireEvent.click(within(await prompt()).getByRole('button', { name: 'Replace' }));
    act(release);

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit note' })).not.toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(app.stored(id)).toMatchObject({ title: 'Mitochondria structure', content: 'Cristae fold. The matrix holds the enzymes.' });
  });
});

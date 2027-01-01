import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Editor } from '@tiptap/core';
import { AllSelection, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NoteLinkEditing } from './noteLinkEditing';
import { linkQuery, linkTo, NoteLinkTrigger, startNoteLink } from './noteLinkTrigger';
import { noteExtensions, writeNoteMarkdown } from './noteMarkdown';

// The note markdown v1, the phone and v2 are all tested against.
const fixture = readFileSync(resolve(__dirname, '../../../core/fixtures/note-markdown/links.md'), 'utf8').split('\n\n');

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function opened(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: noteExtensions({ editing: [NoteLinkEditing, NoteLinkTrigger] }),
    content: markdown,
    contentType: 'markdown',
  });
  editors.push(editor);
  editor.commands.focus('end');
  return editor;
}

// As keystrokes reach the editor: through its text input handlers, or inserted as typed if none takes them.
function type(editor: Editor, text: string) {
  for (const character of text) {
    const { view } = editor;
    const { from, to } = view.state.selection;
    const handled = view.someProp('handleTextInput', (handle) =>
      handle(view, from, to, character, () => view.state.tr.insertText(character, from, to)),
    );
    if (!handled) view.dispatch(view.state.tr.insertText(character, from, to));
  }
}

function press(editor: Editor, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  editor.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
}

const query = (editor: Editor) => linkQuery(editor.state)?.query;

function pick(editor: Editor, note: { id: string; title: string }) {
  const found = linkQuery(editor.state);
  if (!found) throw new Error('No [[ is open');
  linkTo(editor, found, note);
}

const reopened = (markdown: string) => opened(markdown).getJSON();

describe('typing [[ in a note', () => {
  it('takes the text typed after it as the query, spaces included', () => {
    const editor = opened('Glycolysis feeds the');

    type(editor, ' [[krebs cy');

    expect(query(editor)).toBe('krebs cy');
  });

  it('opens with an empty query as soon as both brackets are typed, and not after one', () => {
    const editor = opened();

    type(editor, '[');
    expect(linkQuery(editor.state)).toBeNull();
    type(editor, '[');
    expect(query(editor)).toBe('');
  });

  it('closes once a ] is typed', () => {
    const editor = opened();

    type(editor, '[[kreb]');

    expect(linkQuery(editor.state)).toBeNull();
  });

  it('opens nowhere in a code block', () => {
    const editor = opened('```\ncode\n```');

    type(editor, '[[kreb');

    expect(linkQuery(editor.state)).toBeNull();
  });

  it('closes on Escape, leaving [[ and the query as typed, and stays closed as typing goes on', () => {
    const editor = opened('See');

    type(editor, ' [[kreb');
    expect(press(editor, 'Escape')).toBe(true);
    type(editor, 's cycle');

    expect(linkQuery(editor.state)).toBeNull();
    expect(editor.state.doc.textContent).toBe('See [[krebs cycle');
    expect(writeNoteMarkdown(editor)).toBe('See [[krebs cycle');
  });

  it('opens again for the next [[ typed after one closed with Escape', () => {
    const editor = opened();

    type(editor, '[[kreb');
    press(editor, 'Escape');
    type(editor, ' and [[atp');

    expect(query(editor)).toBe('atp');
  });

  it('gives Up, Down and Enter to the picker while it is open, and to the editor once it is closed', () => {
    const editor = opened();
    const keys: string[] = [];
    editor.storage.noteLinkTrigger.onKeyDown = (event) => {
      keys.push(event.key);
      return true;
    };

    type(editor, '[[kreb');
    press(editor, 'ArrowDown');
    press(editor, 'ArrowUp');
    press(editor, 'Enter');
    press(editor, 'Escape');
    press(editor, 'Enter');

    expect(keys).toEqual(['ArrowDown', 'ArrowUp', 'Enter']);
    expect(editor.state.doc.childCount).toBe(2);
  });

  it('starts from the toolbar with the selected text as its query', () => {
    const editor = opened('the Krebs cycle');
    editor.commands.setTextSelection({ from: 5, to: 16 });

    startNoteLink(editor);

    expect(query(editor)).toBe('Krebs cycle');
    expect(editor.state.doc.textContent).toBe('the [[Krebs cycle');
  });
});

describe('starting a link from the toolbar with text selected', () => {
  const place = (editor: Editor, text: string, end = false) => {
    let at = -1;
    editor.state.doc.descendants((node, pos) => {
      const found = node.isText ? node.text!.indexOf(text) : -1;
      if (at < 0 && found >= 0) at = pos + found + (end ? text.length : 0);
    });
    if (at < 0) throw new Error(`No ${text} in the note`);
    return at;
  };

  /** What starting a link adds, having checked that it is `[[` alone and everything else is as it was. */
  function started(editor: Editor) {
    const before = editor.state.doc;
    startNoteLink(editor);
    const open = linkQuery(editor.state);
    if (!open) return null;
    expect(editor.state.tr.delete(open.from, open.from + 2).doc.toJSON()).toEqual(before.toJSON());
    return { query: open.query, before: editor.state.doc.textBetween(0, open.from, '\n'), after: editor.state.doc.textBetween(open.to, editor.state.doc.content.size, '\n') };
  }

  it('searches for text in one paragraph, and keeps the formatting in it', () => {
    const editor = opened('the **Krebs** *cycle* turns');
    editor.commands.setTextSelection({ from: place(editor, 'Krebs'), to: place(editor, 'cycle', true) });

    expect(started(editor)).toEqual({ query: 'Krebs cycle', before: 'the ', after: ' turns' });
  });

  it('leaves bold text whole around what it types in it', () => {
    const editor = opened('**the Krebs cycle**');
    editor.commands.setTextSelection({ from: place(editor, 'Krebs'), to: place(editor, 'Krebs', true) });

    startNoteLink(editor);

    expect(editor.view.dom.querySelectorAll('strong')).toHaveLength(1);
    expect(editor.view.dom.querySelector('strong')).toHaveTextContent('the [[Krebs cycle');
  });

  it.each([
    ['two paragraphs', 'First **bold** part.\n\nSecond part.', 'First', 'Second', 'First bold part.\nSecond', ' part.'],
    ['a link to a note', 'See [[atp|ATP yield]] for more.', 'See', 'for', 'See [[ATP yield]] for', ' more.'],
    ['part of a link to a note', 'See [[atp|ATP yield]] for more.', 'See', 'ATP', 'See [[ATP yield]]', ' for more.'],
    ['part of a link to a web page', 'See [ATP yield](https://a.org) for more.', 'See', 'ATP', 'See ATP yield', ' for more.'],
    ['a ]', 'See [ATP] for more.', 'See', 'ATP]', 'See [ATP]', ' for more.'],
    ['brackets already round it', 'See [ATP] for more.', 'ATP', 'ATP', 'See [ATP', '] for more.'],
    ['a list', '- one\n- two\n- three', 'one', 'two', 'one\ntwo', '\nthree\n'],
  ])('puts the link after %s, with nothing to search for', (_, markdown, first, last, before, after) => {
    const editor = opened(markdown);
    editor.commands.setTextSelection({ from: place(editor, first), to: place(editor, last, true) });

    expect(started(editor)).toEqual({ query: '', before, after });
  });

  it('searches for a paragraph selected up to the start of the next, as Shift and Down does', () => {
    const editor = opened('Krebs cycle\n\nNext');
    editor.commands.setTextSelection({ from: place(editor, 'Krebs'), to: place(editor, 'Next') });

    expect(started(editor)).toEqual({ query: 'Krebs cycle', before: '', after: '\nNext' });
  });

  it('puts the link after the whole note when all of it is selected', () => {
    const editor = opened('First.\n\nSecond.');
    editor.commands.selectAll();

    expect(started(editor)).toEqual({ query: '', before: 'First.\nSecond.', after: '' });
  });

  it('puts the link after the last of the cells selected in a table', async () => {
    const editor = opened('| A | B |\n| --- | --- |\n| one | two |');
    const { CellSelection } = await import('@tiptap/pm/tables');
    const cells: number[] = [];
    editor.state.doc.descendants((node, pos) => void (/^table(Header|Cell)$/.test(node.type.name) && cells.push(pos)));
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[3]!, cells[0]!)));

    expect(started(editor)).toMatchObject({ query: '', before: 'A\nB\none\ntwo' });
  });

  it.each([
    ['a link to a note', 'See [[atp|ATP]] now', 'See [[ATP]]', ' now'],
    ['a link to a note beside another', '[[atp|ATP]][[krebs|Krebs]] now', null, null],
    ['a link to a web page', 'See [ATP](https://a.org) now', 'See ATP', ' now'],
  ])('keeps %s whole, wherever in it the selection ends', (_, markdown, before, after) => {
    const { size } = opened(markdown).state.doc.firstChild!.content;
    for (let to = 2; to <= size + 1; to += 1) {
      const editor = opened(markdown);
      editor.commands.setTextSelection({ from: 1, to });
      const ids = () => [...editor.view.dom.querySelectorAll('[data-note-id], a[href]')].map((link) => link.outerHTML);
      const links = ids();

      const put = started(editor);

      expect(put, `up to ${to}`).not.toBeNull();
      expect(ids(), `up to ${to}`).toEqual(links);
      const start = before === null ? -1 : 'See '.length + 1;
      if (to > start && to <= (before ?? '').length + 1) expect(put, `up to ${to}`).toEqual({ query: '', before, after });
    }
  });

  const rule = (editor: Editor) => {
    let at = -1;
    editor.state.doc.descendants((node, pos) => void (node.type.name === 'horizontalRule' && (at = pos)));
    return at;
  };

  it.each([
    ['alone', 'First\n\n---\n\nSecond', null, null, 'First\n', 'Second'],
    ['at the start of the note', '---\n\nSecond', null, null, '', 'Second'],
    ['with the text above it', 'First\n\n---\n\nSecond', 'First', null, 'First\n', 'Second'],
    ['with the text below it', 'First\n\n---\n\nSecond', null, 'Second', 'First\nSecond', ''],
  ])('puts the link after a rule selected %s', (_, markdown, first, last, before, after) => {
    const editor = opened(markdown);
    const at = rule(editor);
    if (!first && !last) editor.commands.setNodeSelection(at);
    else editor.commands.setTextSelection({ from: first ? place(editor, first) : at - 1, to: last ? place(editor, last, true) : at + 2 });

    const put = started(editor);

    expect(put?.query).toBe('');
    expect(put?.before.replace(/\n+/g, '\n')).toBe(before);
    expect(put?.after).toBe(after);
  });

  it.each([
    ['that ends in it', 'let', 'let a'],
    ['up to the text below it', 'let', 'After'],
  ])('puts the link after code selected with text above it, %s', (_, __, last) => {
    const editor = opened('Before\n\n```\nlet a\n```\n\nAfter');
    editor.commands.setTextSelection({ from: place(editor, 'Before'), to: place(editor, last, last !== 'After') });

    expect(started(editor)).toEqual({ query: '', before: 'Before\nlet a\n', after: 'After' });
  });

  it.each([
    [
      'links, a rule, a list, code and a table',
      'A **bo** [[a|Aa]][[b|Bb]] z\n\n[w](https://w.org)[v](https://v.org) [q] x\n\n---\n\n- i\n- j [[c|C]]\n\n```\nco\n```\n\n| T | [[d\\|D]] |\n| --- | --- |\n| 1 | e |\n\n---\n\nEnd',
    ],
    ['rules and code one after another', '---\n\n```\na\n```\n\nOne\n\n```\nb\n```\n\n```\nc\n```\n\n---\n\n---\n\n```\nd\n```\n\nTwo\n\n---'],
  ])('adds `[[` alone, but for a space after a bracket, and opens the picker, whatever is selected but code, in a note of %s', (_, markdown) => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = opened(markdown);
    const { state } = editor;
    const { doc } = state;
    const places = Array.from({ length: doc.content.size + 1 }, (_, pos) => pos);
    const inText = places.filter((pos) => doc.resolve(pos).parent.isTextblock);
    const selections = [
      ...inText.flatMap((from) => inText.filter((to) => to >= from).map((to) => TextSelection.create(doc, from, to))),
      ...places.filter((pos) => doc.nodeAt(pos)?.type.name === 'horizontalRule').map((pos) => NodeSelection.create(doc, pos)),
      new AllSelection(doc),
    ];
    const wrong: string[] = [];
    for (const selection of selections) {
      const { from, to, $from, $to } = selection;
      editor.view.updateState(state.apply(state.tr.setSelection(selection)));
      startNoteLink(editor);
      const open = linkQuery(editor.state);
      const inCode = $from.sameParent($to) && !!$from.parent.type.spec.code;
      // A space goes first after a bracket, where `[[[` would open no picker.
      const space = open && editor.state.doc.textBetween(Math.max(0, open.from - 2), open.from) === '[ ' ? 1 : 0;
      const without = open ? editor.state.tr.delete(open.from - space, open.from + 2).doc : editor.state.doc;
      if (!without.eq(doc) || !open !== inCode) wrong.push(`${from} to ${to}`);
    }

    expect(wrong).toEqual([]);
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
  });

  it('puts a space first where the text selected ends in a bracket', () => {
    const editor = opened('See [[atp|ATP yield]] in [');
    editor.commands.selectAll();

    startNoteLink(editor);

    expect(query(editor)).toBe('');
    expect(editor.state.doc.textContent).toBe('See [[ATP yield]] in [ [[');
  });

  it('changes nothing in code, which holds no links', () => {
    const editor = opened('```\nlet a = 1;\n```');
    editor.commands.setTextSelection({ from: place(editor, 'let'), to: place(editor, 'let', true) });
    const before = editor.getJSON();

    startNoteLink(editor);

    expect(editor.getJSON()).toEqual(before);
  });

  it('puts the link chosen after the selection, and is taken back by one undo', () => {
    const editor = opened('First **bold** part.\n\nSecond part.');
    editor.commands.selectAll();
    const before = editor.getMarkdown();

    startNoteLink(editor);
    editor.commands.undo();
    expect(editor.getMarkdown()).toBe(before);

    editor.commands.selectAll();
    startNoteLink(editor);
    pick(editor, { id: 'n2', title: 'Krebs cycle' });
    expect(editor.getMarkdown()).toBe(`${before}[[n2|Krebs cycle]]`);
  });
});

describe('a note linked from the picker', () => {
  it('saves as v1 writes a [[ link', () => {
    const editor = opened();

    type(editor, 'See [[span');
    pick(editor, { id: 'f7a3b2c1-4a5b-4c6d-8e9f-123456789abc', title: 'Spanish Grammar' });

    const saved = writeNoteMarkdown(editor);
    expect(saved).toBe(fixture[1]!.slice(0, saved.length));
    expect(saved).toBe('See [[f7a3b2c1-4a5b-4c6d-8e9f-123456789abc|Spanish Grammar]]');
  });

  it('saves two links typed side by side as v1 writes them, and reopens as it was', () => {
    const editor = opened();

    type(editor, '[[top');
    pick(editor, { id: 'id1', title: 'Topic A' });
    type(editor, '[[top');
    pick(editor, { id: 'id2', title: 'Topic B' });

    const saved = writeNoteMarkdown(editor);
    expect(saved).toBe(fixture[2]);
    expect(reopened(saved)).toEqual(editor.getJSON());
  });

  it('leaves the caret after the link, so typing goes on outside it', () => {
    const editor = opened('See');

    type(editor, ' [[kreb');
    pick(editor, { id: 'n2', title: 'Krebs cycle' });
    type(editor, ' next');

    expect(writeNoteMarkdown(editor)).toBe('See [[n2|Krebs cycle]] next');
    expect(linkQuery(editor.state)).toBeNull();
  });

  it('is named Untitled when its note has no title, as v1 names it', () => {
    const editor = opened();

    type(editor, '[[');
    pick(editor, { id: 'n3', title: '  ' });

    expect(writeNoteMarkdown(editor)).toBe('[[n3|Untitled]]');
  });

  it('keeps the rest of the paragraph after the query', () => {
    const editor = opened('See  for more');
    editor.commands.setTextSelection(5);

    type(editor, '[[kreb');
    pick(editor, { id: 'n2', title: 'Krebs cycle' });

    expect(writeNoteMarkdown(editor)).toBe('See [[n2|Krebs cycle]] for more');
  });
});

describe('a [[ typed inside an existing link', () => {
  it('opens no picker', () => {
    const editor = opened('See [[n2|Krebs]]');
    // Inside the link's text, after "Kre".
    editor.commands.setTextSelection(10);

    type(editor, '[[');

    expect(linkQuery(editor.state)).toBeNull();
  });

  it('opens no picker inside a web link', () => {
    const editor = opened('See [the guide](https://example.com)');
    // Inside the link's text, after "the".
    editor.commands.setTextSelection(9);

    type(editor, '[[');

    expect(linkQuery(editor.state)).toBeNull();
  });
});

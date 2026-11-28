import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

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

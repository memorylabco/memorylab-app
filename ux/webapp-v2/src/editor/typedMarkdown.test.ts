import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Editor, type Extensions } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

import { pageExtensions } from '../pages/pageExtensions';
import { noteExtensions } from './noteMarkdown';

// What a person types, which v2's notes and pages and the phone are all tested against.
const fixture = (name: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../core/fixtures/typed-formatting', name), 'utf8'));
const staysText: string[] = fixture('stays-text.json');
const formats: { typed: string; saved: string }[] = fixture('formats.json');

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function opened(extensions: Extensions, content = '') {
  const editor = new Editor({ element: document.createElement('div'), extensions, content });
  editors.push(editor);
  editor.commands.focus('end');
  return editor;
}

function press(editor: Editor, key: string, modifiers: KeyboardEventInit = {}) {
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
}

// As keystrokes reach the editor: through its text input handlers, or inserted as typed if none takes them.
function type(editor: Editor, text: string) {
  for (const character of text) {
    if (character === '\n') {
      press(editor, 'Enter');
      continue;
    }
    const { view } = editor;
    const { from, to } = view.state.selection;
    const insert = () => view.state.tr.insertText(character, from, to);
    if (!view.someProp('handleTextInput', (handle) => handle(view, from, to, character, insert))) view.dispatch(insert());
  }
}

const undo = (editor: Editor) => press(editor, 'z', { ctrlKey: true });

const typedInto = (extensions: Extensions, text: string) => {
  const editor = opened(extensions);
  type(editor, text);
  return editor;
};

const asText = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

describe.each([
  ['a note', () => noteExtensions()],
  ['a page', () => pageExtensions],
])('typed in %s', (_place, extensions) => {
  it.each(staysText)('stays as typed: %s', (text) => {
    expect(typedInto(extensions(), text).getJSON()).toEqual(asText(text));
  });

  it.each([
    ['*word*', '*word*'],
    ['**two words**', '**two words**'],
    ['_word_', '_word_'],
    ['~~gone~~', '~~gone~~'],
    ['# ', '# '],
    ['- ', '- '],
    ['+ ', '+ '],
    ['3. ', '3. '],
    ['> ', '> '],
    ['``` ', '``` '],
    ['---\n', '---'],
    ['```js\n', '```js'],
  ])('%j comes back as typed on Undo, and on Backspace', (typed, back) => {
    const undone = typedInto(extensions(), typed);
    const before = undone.getJSON();
    undo(undone);
    const erased = typedInto(extensions(), typed);
    press(erased, 'Backspace');

    expect(before).not.toEqual(asText(back));
    expect(undone.getJSON()).toEqual(asText(back));
    expect(erased.getJSON()).toEqual(asText(back));
  });

  it('takes back only what was typed after the formatting, then the formatting', () => {
    const editor = typedInto(extensions(), 'A *word* more');
    undo(editor);
    expect(editor.getText()).toBe('A word');
    undo(editor);
    expect(editor.getJSON()).toEqual(asText('A *word*'));
  });
});

describe('typed in a note', () => {
  it.each(staysText)('reads back as typed once saved: %s', (text) => {
    const saved = typedInto(noteExtensions(), text).getMarkdown();
    const reopened = new Editor({ element: document.createElement('div'), extensions: noteExtensions(), content: saved, contentType: 'markdown' });
    editors.push(reopened);

    expect(reopened.getText()).toBe(text);
  });

  it.each(formats)('formats $typed', ({ typed, saved }) => {
    expect(typedInto(noteExtensions(), typed).getMarkdown()).toBe(saved);
  });

  it('leaves a marker the note escaped as text', () => {
    const editor = new Editor({ element: document.createElement('div'), extensions: noteExtensions(), content: '\\*word', contentType: 'markdown' });
    editors.push(editor);
    editor.commands.focus('end');
    type(editor, '*');

    expect(editor.getText()).toBe('*word*');
  });

  it('formats nothing where the letter after the caret would run on from it', () => {
    const editor = typedInto(noteExtensions(), '_wordmore');
    editor.commands.setTextSelection(6);
    type(editor, '_');

    expect(editor.getJSON()).toEqual(asText('_word_more'));
  });
});

describe('typed in a page', () => {
  it('sets code between backticks', () => {
    expect(typedInto(pageExtensions, 'Call `x * y * z` once').getHTML()).toBe('<p>Call <code>x * y * z</code> once</p>');
  });

  it.each(['5` and 6` long', '`` and ``'])('leaves other backticks as typed: %s', (text) => {
    expect(typedInto(pageExtensions, text).getJSON()).toEqual(asText(text));
  });
});

describe('pasted in a page as plain text', () => {
  it('stays as pasted', () => {
    const editor = opened(pageExtensions);
    editor.view.pasteText('5 * 3 = 15 and 2 * 4 = 8', new Event('paste') as ClipboardEvent);

    expect(editor.getJSON()).toEqual(asText('5 * 3 = 15 and 2 * 4 = 8'));
  });
});

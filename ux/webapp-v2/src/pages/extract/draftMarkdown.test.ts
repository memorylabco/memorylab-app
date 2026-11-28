import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

import { noteExtensions } from '../../editor/noteMarkdown';
import { draftMarkdown } from './draftMarkdown';

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

// The note as the note editor opens it.
function opened(markdown: string) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: noteExtensions(),
    content: markdown,
    contentType: 'markdown',
  });
  editors.push(editor);
  return editor;
}

// Each paragraph's text, with a line break as a newline.
function shown(editor: Editor) {
  const blocks: string[] = [];
  editor.state.doc.forEach((block) => blocks.push(block.textBetween(0, block.content.size, '\n', '\n')));
  return blocks.join('\n\n');
}

describe('an AI draft saved as a note', () => {
  it.each([
    ['plain text', 'The chain pumps protons across the inner membrane.'],
    ['stars and underscores', '2 * 3 = 6, *not italic*, **not bold** and snake_case'],
    [
      'what markdown reads as a heading, list or quote',
      '# not a heading\n\n- not a list\n\n1. not a list\n\n> not a quote',
    ],
    ['brackets, backticks and tags', 'See [x](y), [[not a link]], `code` and <br>'],
    ['paragraphs and line breaks', 'First paragraph.\n\nSecond, on\ntwo lines.'],
  ])('opens in the note editor as the AI wrote it: %s', (_case, text) => {
    expect(shown(opened(draftMarkdown(text)))).toBe(text);
  });
});

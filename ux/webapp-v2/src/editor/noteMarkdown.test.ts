import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Editor, type JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

import { noteExtensions, writeNoteMarkdown } from './noteMarkdown';

// The notes all three apps are tested against: v2, v1's web app and the phone.
const fixtures = resolve(__dirname, '../../../core/fixtures/note-markdown');
const notes = readdirSync(fixtures)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ name: file.slice(0, -'.md'.length), markdown: readFileSync(join(fixtures, file), 'utf8') }));

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function editor(content: string | JSONContent, contentType?: 'markdown') {
  const created = new Editor({ element: document.createElement('div'), extensions: noteExtensions(), content, contentType });
  editors.push(created);
  return created;
}

const opened = (markdown: string) => editor(markdown, 'markdown');
const saved = (markdown: string) => writeNoteMarkdown(opened(markdown));

const paragraphs = (...texts: string[]): JSONContent => ({
  type: 'doc',
  content: texts.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});

// Text the user typed, as the editor's document holds it.
const typed = (...texts: string[]) => editor(paragraphs(...texts));

function shownText(markdown: string) {
  const blocks: string[] = [];
  opened(markdown).state.doc.forEach((block) => blocks.push(block.textContent));
  return blocks;
}

describe('a note v2 opens and saves without an edit', () => {
  it.each(notes)('is saved byte for byte for $name', ({ markdown }) => {
    expect(saved(markdown)).toBe(markdown);
  });
});

describe('a note with backslash escapes', () => {
  it('shows each escaped character without its backslash', () => {
    expect(shownText('2 \\* 3 = 6 in C:\\\\Users, \\# one and \\[x\\](y)')).toEqual(['2 * 3 = 6 in C:\\Users, # one and [x](y)']);
  });

  it('saves text typed between two escaped characters as typed', () => {
    const note = opened('\\*\\*');
    note.view.dispatch(note.state.tr.insertText('x!', 2));
    expect(writeNoteMarkdown(note)).toBe('\\*x!\\*');
  });
});

describe('text the user types', () => {
  it.each([
    ['a backslash before a star, a lone backslash and stars', '2 \\* 3, a \\ alone and *not italic*'],
    ['stars and underscores around words', '**not bold** and __not bold__ and _not italic_'],
    ['a hash at the start', '# not a heading'],
    ['a dash at the start', '- not a list'],
    ['a number and a dot at the start', '1. not a list'],
    ['a greater-than sign at the start', '> not a quote'],
    ['brackets and parentheses', '[not a link](see below) and [[not a note link]]'],
    ['backticks', 'Type `npm test` to run them.'],
    ['tags and comments', 'Use <br> or <!-- x --> and <span>'],
    ['tildes', '~~not struck~~'],
    ['an HTML entity', 'Fish &amp; chips'],
  ])('reads back as typed: %s', (_case, text) => {
    const markdown = writeNoteMarkdown(typed(text));
    expect(shownText(markdown)).toEqual([text]);
  });

  it('keeps characters that markdown would read as text unescaped', () => {
    const text = '2 * 3 = 6, snake_case_name, 50% off, a # b, 1) one';
    expect(writeNoteMarkdown(typed(text))).toBe(text);
  });

  it('escapes only the paragraph that needs it', () => {
    expect(writeNoteMarkdown(typed('Plain, with a full stop.', '*typed stars*'))).toMatch(/^Plain, with a full stop\.\n\n/);
  });
});

describe('a code block', () => {
  it('is fenced so that a fence inside it stays inside', () => {
    const note = editor({
      type: 'doc',
      content: [{ type: 'codeBlock', attrs: { language: 'md' }, content: [{ type: 'text', text: '```js\nx\n```' }] }],
    });
    const markdown = writeNoteMarkdown(note);
    expect(opened(markdown).getJSON()).toEqual(note.getJSON());
  });
});

describe('empty paragraphs after the last block', () => {
  it('are not written, since markdown has no way to hold them', () => {
    const note = editor({
      type: 'doc',
      content: [
        ...paragraphs('Verbs:').content!,
        { type: 'bulletList', content: [{ type: 'listItem', content: paragraphs('ser').content }] },
        { type: 'paragraph' },
        { type: 'paragraph' },
      ],
    });
    expect(writeNoteMarkdown(note)).toBe('Verbs:\n\n- ser');
  });
});

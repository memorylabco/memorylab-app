import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Editor, Extension, type JSONContent } from '@tiptap/core';
import { Marked } from 'marked';
import { afterEach, describe, expect, it } from 'vitest';

import { noteExtensions, showNoteMarkdown, writeNoteMarkdown } from './noteMarkdown';
import { wrapWithBrackets } from './noteLink';

// The notes all three apps are tested against: v2, v1's web app and the phone.
const fixtures = resolve(__dirname, '../../../core/fixtures/note-markdown');
const notes = readdirSync(fixtures)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ name: file.slice(0, -'.md'.length), markdown: readFileSync(join(fixtures, file), 'utf8') }));

// Markdown of every kind, which v2 and the phone are both tested against.
const syntaxFixtures = resolve(__dirname, '../../../core/fixtures/markdown-syntax');
const syntax = readdirSync(syntaxFixtures)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ name: file.slice(0, -'.md'.length), markdown: readFileSync(join(syntaxFixtures, file), 'utf8') }));

// What a markdown reader that knows all of markdown shows for it. TipTap adds its own rules to marked's shared copy.
const reader = new Marked({
  async: false,
  gfm: true,
  // The editor doesn't keep whether a list has blank lines between its items, which decides where marked puts a box.
  walkTokens: (token) => {
    if (token.type !== 'list_item' || !token.tokens) return;
    for (const child of token.tokens) if (child.type === 'text') child.type = 'paragraph';
    const [box, first] = token.tokens;
    if (box?.type !== 'checkbox' || first?.type !== 'paragraph') return;
    first.tokens = [box, ...(first.tokens ?? [])];
    token.tokens.shift();
  },
});
const html = (markdown: string) => reader.parse(markdown) as string;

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

describe('a note v2 opens and saves after an edit elsewhere', () => {
  it.each(syntax)('says what it said, and saves the same again, for $name', ({ markdown }) => {
    const note = opened(markdown);
    const once = note.getMarkdown();

    expect(() => note.state.doc.check()).not.toThrow();
    expect(html(once)).toBe(html(markdown));
    expect(saved(once)).toBe(once);
  });
});

describe('a numbered item whose text goes on over more lines', () => {
  it.each(['', ' ', '  ', '   ', '     '])('keeps every letter, with the lines indented by “%s”', (indent) => {
    const note = opened(`1. one\n${indent}two\n${indent}a_1\n2. three`);

    expect(depths(note)).toEqual(['1: one\ntwo\na_1', '1: three']);
    expect(note.getMarkdown()).toBe('1. one\n   two\n   a_1\n2. three');
    expect(saved(note.getMarkdown())).toBe(note.getMarkdown());
  });

  it.each([
    [0, 0],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 3],
    [3, 7],
    [5, 2],
  ])('keeps the whole of a formula, with its lines indented by %i and one that starts as a list does by %i', (indent, further) => {
    const note = opened(`1. $$\n${' '.repeat(indent)}x\n${' '.repeat(further)}+ y\n${' '.repeat(indent)}$$\n2. b`);
    const shown = depths(note);

    expect(shown.map((text) => text.replace(/\n +/g, '\n'))).toEqual(['1: $$\nx\n+ y\n$$', '1: b']);
    expect(depths(opened(note.getMarkdown()))).toEqual(shown);
    expect(saved(note.getMarkdown())).toBe(note.getMarkdown());
  });

  it('ends at the next number, though both items open with two dollar signs', () => {
    expect(depths(opened('1. $$ a\n2. $$ b'))).toEqual(['1: $$ a', '1: $$ b']);
  });

  it('takes no item of a list numbered another way for its text', () => {
    expect(depths(opened('1. one\n1) two\n2) three\n2. four'))).toEqual(['1: one', '1: two', '1: three', '1: four']);
  });

  it('keeps the whole of a formula on lines of its own', () => {
    const markdown = '1. $$\n   a_1\n   + b\n   $$\n2. $$\n   c\n   $$';

    expect(depths(opened(markdown))).toEqual(['1: $$\na_1\n+ b\n$$', '1: $$\nc\n$$']);
    expect(saved(markdown)).toBe(markdown);
  });
});

// Lists as v1, v2 and the phone saved them, with nested items two spaces in under any marker.
const savedLists: { name: string; saved: string; shows: string[]; savesAs: string }[] = JSON.parse(
  readFileSync(resolve(__dirname, '../../../core/fixtures/lists-saved-two-spaces-in/lists.json'), 'utf8'),
);

// Each block of text, with how many lists deep it is.
function depths(note: Editor) {
  const shown: string[] = [];
  note.state.doc.descendants((block, pos) => {
    const isTable = block.type.name === 'table';
    if (!block.isTextblock && !isTable) return true;
    const $pos = note.state.doc.resolve(pos);
    const items = Array.from({ length: $pos.depth + 1 }, (_, depth) => $pos.node(depth)).filter((node) => node.type.name === 'listItem');
    if (items.length) shown.push(`${items.length}: ${isTable ? block.attrs.source : block.textContent}`);
    return false;
  });
  return shown;
}

describe('a note saved with its nested lists two spaces in', () => {
  it.each(savedLists)('opens nested, and saves as markdown reads it nested, for $name', ({ saved: before, shows, savesAs }) => {
    const note = opened(before);

    expect(depths(note)).toEqual(shows);
    expect(note.getMarkdown()).toBe(savesAs);
    expect(depths(opened(savesAs))).toEqual(shows);
  });
});

// Stands for markdown the readers fail on, which none is known to.
const Unreadable = Extension.create({
  name: 'unreadable',
  markdownTokenizer: {
    name: 'unreadable',
    level: 'block',
    start: () => -1,
    tokenize: (src) => {
      if (src.startsWith('%%throws%%')) throw new Error('It can’t be read.');
      return src.startsWith('%%unknown%%') ? { type: 'unreadable', raw: src } : undefined;
    },
  },
  parseMarkdown: () => ({ type: 'no such block' }),
});

describe.each(['%%throws%%', '%%unknown%%'])('a note that can’t be read, as %s', (unreadable) => {
  const markdown = `# Verbs\n\n- *Ser* and\n  _estar_\n\n\n${unreadable} [[n1|Nouns]]\n`;
  const withUnreadable = (content: string) => {
    const created = new Editor({ element: document.createElement('div'), extensions: noteExtensions({ editing: [Unreadable] }), content, contentType: 'markdown' });
    editors.push(created);
    return created;
  };

  it('opens as its markdown, and is saved byte for byte', () => {
    const editor = withUnreadable(markdown);

    expect(editor.state.doc.textContent).toBe(markdown);
    expect(writeNoteMarkdown(editor)).toBe(markdown);
  });

  it('is saved with what is typed in it, and the rest as it was', () => {
    const editor = withUnreadable(markdown);

    editor.commands.insertContentAt(3, 'Two ');

    expect(writeNoteMarkdown(editor)).toBe(markdown.replace('# ', '# Two '));
  });

  it('shows as its markdown when it comes from another tab', () => {
    const editor = withUnreadable('Nouns');

    showNoteMarkdown(editor, markdown);

    expect(editor.state.doc.textContent).toBe(markdown);
  });
});

describe('a quote with a line that starts with a tag', () => {
  it('keeps every line, and saves the same again', () => {
    const note = opened('> One\n<b>two</b>\n> three\nfour');

    expect(note.state.doc.textBetween(0, note.state.doc.content.size, '\n')).toBe('One\n<b>two</b>\nthree\nfour');
    expect(saved(note.getMarkdown())).toBe(note.getMarkdown());
  });
});

describe('a task with a line that starts with a tag', () => {
  it.each([
    ['below its text', '- [ ] Keep me\n  <b>Tag</b>\n- Next', ['[ ] Keep me', '<b>Tag</b>', 'Next']],
    ['below its text, in a list with blank lines', '- [ ] Keep me\n  <b>Tag</b>\n\n- Next', ['[ ] Keep me', '<b>Tag</b>', 'Next']],
  ])('keeps its box and all its text, %s', (_, markdown, texts) => {
    const blocks: string[] = [];
    opened(markdown).state.doc.descendants((node) => void (node.isTextblock && blocks.push(node.textContent)));

    expect(blocks.join('\n')).toBe(texts.join('\n'));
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
  it('keeps characters that markdown would read as text unescaped', () => {
    const text = '2 * 3 = 6, snake_case_name, 50% off, a # b, 1) one';
    expect(writeNoteMarkdown(typed(text))).toBe(text);
  });

  it('escapes only the paragraph that needs it', () => {
    expect(writeNoteMarkdown(typed('Plain, with a full stop.', '*typed stars*'))).toMatch(/^Plain, with a full stop\.\n\n/);
  });
});

// Markdown characters typed as text, which v2 and the phone are both tested against.
const typedTexts: string[] = JSON.parse(readFileSync(resolve(__dirname, '../../../core/fixtures/typed-note-text/texts.json'), 'utf8'));

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text: value, ...(marks && { marks }) });
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const item = (value: string): JSONContent => ({ type: 'listItem', content: [paragraph(text(value))] });

const places: [string, (typed: string) => JSONContent[], string[]][] = [
  ['a paragraph', (typed) => [paragraph(text(typed))], typedTexts],
  ['a sentence', (typed) => [paragraph(text(`Before ${typed} after.`))], typedTexts],
  ['a paragraph after another', (typed) => [paragraph(text('Before')), paragraph(text(typed))], typedTexts],
  ['a heading', (typed) => [{ type: 'heading', attrs: { level: 2 }, content: [text(typed)] }], typedTexts],
  ['a list item', (typed) => [{ type: 'bulletList', content: [item(typed)] }], typedTexts],
  ['a numbered list item', (typed) => [{ type: 'orderedList', attrs: { start: 1 }, content: [item(typed)] }], typedTexts],
  ['a quote', (typed) => [{ type: 'blockquote', content: [paragraph(text(typed))] }], typedTexts],
  ['bold text', (typed) => [paragraph(text('Before '), text(typed, [{ type: 'bold' }]), text(' after.'))], typedTexts],
  ['italic text', (typed) => [paragraph(text('Before '), text(typed, [{ type: 'italic' }]), text(' after.'))], typedTexts],
  ['the line after a line break', (typed) => [paragraph(text('Before'), { type: 'hardBreak' }, text(typed))], typedTexts],
  ['the text after a note link', (typed) => [paragraph(...wrapWithBrackets([text('Topic A')], 'id1'), text(` ${typed}`))], typedTexts],
  ["a link's text", (typed) => [paragraph(text(typed, [{ type: 'link', attrs: { href: 'https://example.com' } }]))], typedTexts],
];

// What the editor shows: each run of text with its formatting, but not which characters were loaded escaped.
function shown(node: JSONContent): JSONContent {
  const marks = node.marks?.filter((mark) => mark.type !== 'escapedCharacter');
  const content: JSONContent[] = [];
  for (const child of (node.content ?? []).map(shown)) {
    const last = content.at(-1);
    if (child.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks) === JSON.stringify(child.marks)) {
      last.text = `${last.text}${child.text}`;
    } else content.push({ ...child });
  }
  return { ...node, marks: marks?.length ? marks : undefined, content: node.content && content };
}

describe.each(places)('text the user types in %s', (_place, place, texts) => {
  it.each(texts)('reads back as typed and saves the same again: %s', (typedText) => {
    const note = editor({ type: 'doc', content: place(typedText) });
    const markdown = writeNoteMarkdown(note);
    const reopened = opened(markdown);

    expect({ markdown, shows: shown(reopened.getJSON()) }).toEqual({ markdown, shows: shown(note.getJSON()) });
    expect(writeNoteMarkdown(reopened)).toBe(markdown);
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

describe.each([
  ['a note link', (title: string) => `[[id1|${title}]]`],
  ['a link to a note not made yet', (title: string) => `[[${title}]]`],
])('%s the note already holds', (_link, link) => {
  it.each(['x_y', 'C-3PO', 'a *b* c', 'Topic: A (2) & more!', 'x\\_y'])(
    'shows its text %s as before once text typed beside it is escaped',
    (title) => {
      const loaded: JSONContent = opened(`${link(title)} and`).getJSON();
      loaded.content![0]!.content!.push(text(' *typed*'));
      const note = editor(loaded);

      expect(shown(opened(writeNoteMarkdown(note)).getJSON())).toEqual(shown(note.getJSON()));
    },
  );
});

const pastedTable = `<h2>Wars</h2><p>Rome fought <strong>three</strong> wars.</p>
<table><tr><th>War</th><th>Years</th></tr><tr><td>First</td><td>264-241 BC</td></tr>
<tr><td><a href="https://example.com">Second</a></td><td>218 | 201 BC</td></tr></table><ul><li>Carthage</li></ul>`;
const pastedTableMarkdown = `## Wars

Rome fought **three** wars.

| War | Years |
| --- | --- |
| First | 264-241 BC |
| [Second](https://example.com) | 218 \\| 201 BC |

- Carthage`;

describe('text the user pastes', () => {
  it.each(['*not italic*', '**not bold** and __not bold__ and _not italic_', '~~not struck~~', '2 \\* 3'])(
    'shows and reads back as pasted, as plain text: %s',
    (pasted) => {
      const note = editor('');
      note.view.pasteText(pasted, new Event('paste') as ClipboardEvent);
      const asTyped = shown(typed(pasted).getJSON());

      expect(shown(note.getJSON())).toEqual(asTyped);
      expect(shown(opened(writeNoteMarkdown(note)).getJSON())).toEqual(asTyped);
    },
  );

  it('keeps the formatting of rich text', () => {
    const note = editor('');
    note.view.pasteHTML('<p><em>italic</em> and <strong>bold</strong></p>', new Event('paste') as ClipboardEvent);

    expect(writeNoteMarkdown(note)).toBe('*italic* and **bold**');
  });

  it('keeps a table pasted alone over text in a paragraph as a block of its own', () => {
    const note = opened('hello world');
    note.commands.setTextSelection({ from: 6, to: 7 });
    note.view.pasteHTML('<table><tr><td>A</td><td>B</td></tr><tr><td>X</td><td>Y</td></tr></table>', new Event('paste') as ClipboardEvent);

    expect(writeNoteMarkdown(note)).toBe('hello\n\n| A | B |\n| --- | --- |\n| X | Y |\n\nworld');
  });

  it('keeps the rows and cells of a table, as a markdown table', () => {
    const note = editor('');
    note.view.pasteHTML(pastedTable, new Event('paste') as ClipboardEvent);

    expect(writeNoteMarkdown(note)).toBe(pastedTableMarkdown);
    expect(() => note.state.doc.check()).not.toThrow();
  });
});

describe('a link whose text holds brackets', () => {
  const marksOf = (note: Editor) => (note.getJSON().content![0]!.content ?? []).flatMap((child: JSONContent) => child.marks?.map((mark) => mark.type) ?? []);

  it.each([
    ['[\\[\\[Topic A\\]\\]](https://example.com)', '[[Topic A]]'],
    ['[\\[\\[n1|Topic A\\]\\]](https://example.com)', '[[n1|Topic A]]'],
    ['[\\[x\\]\\(y\\)](https://example.com)', '[x](y)'],
    ['[a \\] b](https://example.com "Title")', 'a ] b'],
  ])('shows the brackets escaped in it as text, and is saved as it was: %s', (markdown, shows) => {
    const note = opened(markdown);

    expect(note.state.doc.child(0).textContent).toBe(shows);
    expect(marksOf(note)).toContain('link');
    expect(marksOf(note)).not.toContain('noteLink');
    expect(writeNoteMarkdown(note)).toBe(markdown);
  });

  it('keeps their backslashes where the link goes by an address below the text', () => {
    const note = opened('[a \\[b\\]][1]\n\n[1]: https://example.com');

    expect(note.state.doc.child(0).textContent).toBe('a [b]');
    expect(writeNoteMarkdown(note)).toBe('[a \\[b\\]](https://example.com)\n\n[1]: https://example.com');
  });

  it('keeps brackets that need no escape as they were', () => {
    const markdown = '[a [b] c](https://example.com)';

    expect(opened(markdown).state.doc.textContent).toBe('a [b] c');
    expect(saved(markdown)).toBe(markdown);
  });
});

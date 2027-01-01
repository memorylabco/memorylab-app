/// <reference types="jest" />
import fs from 'node:fs';
import path from 'node:path';
import { Editor, type Extensions, type JSONContent } from '@tiptap/core';
import { JSDOM } from 'jsdom';
import { Marked } from 'marked';
import { noteContentExtensions, toNoteEditorContent } from './noteContent';
import { wrapWithBrackets } from './NoteLink';

// Markdown characters typed as text, which v2 and the phone are both tested against.
const typedTexts: string[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../../core/fixtures/typed-note-text/texts.json'), 'utf8'),
);

// Markdown of every kind, which v2 and the phone are both tested against.
const syntaxFixtures = path.join(__dirname, '../../../core/fixtures/markdown-syntax');
const syntax = fs
  .readdirSync(syntaxFixtures)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ name: file.slice(0, -'.md'.length), markdown: fs.readFileSync(path.join(syntaxFixtures, file), 'utf8') }));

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

// The editor reads note links in as HTML, and React Native's test environment has no DOMParser.
Object.assign(globalThis, { DOMParser: new JSDOM().window.DOMParser });

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function editor(content: string | JSONContent, contentType?: 'markdown') {
  const created = new Editor({ element: null, extensions: noteContentExtensions() as Extensions, content, contentType });
  editors.push(created);
  return created;
}

const opened = (markdown: string) => editor(toNoteEditorContent(markdown), 'markdown');
const saved = (markdown: string) => opened(markdown).getMarkdown();

describe('a note the phone opens and saves after an edit elsewhere', () => {
  test.each(syntax)('says what it said, and saves the same again, for $name', ({ markdown }) => {
    const note = opened(markdown);
    const once = note.getMarkdown();

    expect(() => note.state.doc.check()).not.toThrow();
    expect(html(once)).toBe(html(markdown));
    expect(saved(once)).toBe(once);
  });
});

describe('a task that starts with a tag', () => {
  test('opens with its box beside it, and is saved as it was', () => {
    const note = opened('- [x] <b>Hi</b>\n- [ ] Next');

    expect(note.state.doc.textBetween(0, note.state.doc.content.size, '\n')).toBe('[x] <b>Hi</b>\n[ ] Next');
    expect(note.getMarkdown()).toBe('- [x] <b>Hi</b>\n- [ ] Next');
  });
});

describe('a quote with a line that starts with a tag', () => {
  test('keeps every line, and saves the same again', () => {
    const note = opened('> One\n<b>two</b>\n> three\nfour');

    expect(note.state.doc.textBetween(0, note.state.doc.content.size, '\n')).toBe('One\n<b>two</b>\nthree\nfour');
    expect(saved(note.getMarkdown())).toBe(note.getMarkdown());
  });
});

// Lists as v1, v2 and the phone saved them, with nested items two spaces in under any marker.
const savedLists: { name: string; saved: string; shows: string[]; savesAs: string }[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../../core/fixtures/lists-saved-two-spaces-in/lists.json'), 'utf8'),
);

// Each block of text, with how many lists deep it is.
function depths(note: Editor) {
  const shown: string[] = [];
  note.state.doc.descendants((block, pos) => {
    if (!block.isTextblock) return true;
    const $pos = note.state.doc.resolve(pos);
    const items = Array.from({ length: $pos.depth + 1 }, (_, depth) => $pos.node(depth)).filter((node) => node.type.name === 'listItem');
    if (items.length) shown.push(`${items.length}: ${block.textContent}`);
    return false;
  });
  return shown;
}

describe('a formula', () => {
  const texts = (note: ReturnType<typeof opened>) => {
    const shown: string[] = [];
    note.state.doc.descendants((block) => {
      if (block.isTextblock) shown.push(block.textContent);
    });
    return shown;
  };

  test.each([
    ['with a line that starts as a list does', '$$\nx\n+ y\n- z\n$$', ['$$\nx\n+ y\n- z\n$$']],
    ['with lines of every other kind', '$$\nx\n= y\n=\n> z\n1. 2\n# a\n$$', ['$$\nx\n= y\n=\n> z\n1. 2\n# a\n$$']],
    ['with such a line, after a sentence and before another', 'So\n$$\nx\n+ y\n$$\nholds.', ['So\n$$\nx\n+ y\n$$\nholds.']],
    ['with such a line, in brackets', '\\[\nf = \\frac{1}{2} \\\\\n- 1\n\\]', ['\\[\nf = \\frac{1}{2} \\\\\n- 1\n\\]']],
    ['with such a line, before a list', '$$\nx\n+ y\n$$\n\n- a\n- b', ['$$\nx\n+ y\n$$', 'a', 'b']],
    ['with such a line, below a bulleted item’s text', '- a\n\n  $$\n  x\n  + y\n  $$', ['a', '$$\nx\n+ y\n$$']],
    ['with such a line, at the start of a bulleted item', '- $$\n  x\n  + y\n  $$\n- b', ['$$\nx\n+ y\n$$', 'b']],
    ['with such a line, at the start of an item in another', '- a\n  - $$\n    x\n    - y\n    $$', ['a', '$$\nx\n- y\n$$']],
    ['with such a line, at the start of a numbered item', '1. $$\n   x\n   + y\n   $$\n2. b', ['$$\nx\n+ y\n$$', 'b']],
    ['with such a line, in a quote', '> $$\n> x\n> + y\n> $$', ['$$\nx\n+ y\n$$']],
    ['with braces and stars markdown would read', 'Then $\\{a_1 * b_2 * c_3\\}$ holds', ['Then $\\{a_1 * b_2 * c_3\\}$ holds']],
  ])('%s shows as it was written, and is saved so', (_, markdown, shows) => {
    const note = opened(markdown);

    expect(texts(note)).toEqual(shows);
    expect(note.getMarkdown()).toBe(markdown);
  });

  test.each([
    ['after', 'See [[n1|Sums]]:\n$$\nx\n+ y\n$$'],
    ['after one that starts the note', '[[n1|Sums]]:\n$$\nx\n+ y\n$$'],
    ['before one that starts a line', '$$\nx\n+ y\n$$\n[[n1|Sums]] says so'],
    ['after one that starts an item', '- [[n1|Sums]]: $$\n  x\n  + y\n  $$\n- b'],
  ])('%s a link to a note is saved as it was written, with the link', (_, markdown) => {
    const note = opened(markdown);

    expect(texts(note)[0]).toContain('$$\nx\n+ y\n$$');
    expect(JSON.stringify(note.getJSON())).toContain('"noteId":"n1"');
    expect(note.getMarkdown()).toBe(markdown);
  });

  // Markdown reads an item's text a line at a time, so it finds a link's address there that it wouldn't in a paragraph.
  test.each([
    ['at the start of a bulleted item', '- $$\nx\n[a]: b\n$$\n- c'],
    ['below a bulleted item’s text', '- c\n\n  $$\n  x\n  [a]: b\n  $$'],
    ['in an item in another', '- c\n  - $$\n  x\n  [a]: b\n  $$'],
  ])('with a line that looks like a link’s address stays whole %s', (_, markdown) => {
    const note = opened(markdown);

    expect(texts(note).sort()).toEqual(['$$\nx\n[a]: b\n$$', 'c']);
    expect(note.getMarkdown()).toBe(markdown);
  });

  test('typed in a note is saved as typed, though the text around it is escaped', () => {
    const text = '*Not italic* but $\\{x\\} \\, y$ is maths';
    const note = editor({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

    expect(note.getMarkdown()).toContain('$\\{x\\} \\, y$');
    expect(texts(opened(note.getMarkdown()))).toEqual([text]);
  });
});
describe('a numbered item', () => {
  test('takes no item of a list numbered another way for its text', () => {
    expect(depths(opened('1. one\n1) two\n2) three\n2. four'))).toEqual(['1: one', '1: two', '1: three', '1: four']);
  });
});
describe('a note saved with its nested lists two spaces in', () => {
  test.each(savedLists)('opens nested, and saves as markdown reads it nested, for $name', ({ saved: before, shows, savesAs }) => {
    const note = opened(before);

    expect(depths(note)).toEqual(shows);
    expect(note.getMarkdown()).toBe(savesAs);
    expect(depths(opened(savesAs))).toEqual(shows);
  });
});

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
    const last = content[content.length - 1];
    if (child.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks) === JSON.stringify(child.marks)) {
      last.text = `${last.text}${child.text}`;
    } else content.push({ ...child });
  }
  return { ...node, marks: marks?.length ? marks : undefined, content: node.content && content };
}

describe.each(places)('text the user types in %s', (_place, place, texts) => {
  test.each(texts)('reads back as typed and saves the same again: %s', (typedText) => {
    const note = editor({ type: 'doc', content: place(typedText) });
    const markdown = note.getMarkdown();
    const reopened = opened(markdown);

    expect({ markdown, shows: shown(reopened.getJSON()) }).toEqual({ markdown, shows: shown(note.getJSON()) });
    expect(reopened.getMarkdown()).toBe(markdown);
  });
});

describe.each([
  ['a note link', (title: string) => `[[id1|${title}]]`],
  ['a link to a note not made yet', (title: string) => `[[${title}]]`],
])('%s the note already holds', (_link, link) => {
  test.each(['x_y', 'C-3PO', 'a *b* c', 'Topic: A (2) & more!', 'x\\_y'])(
    'shows its text %s as before once text typed beside it is escaped',
    (title) => {
      const loaded: JSONContent = opened(`${link(title)} and`).getJSON();
      loaded.content![0]!.content!.push(text(' *typed*'));
      const note = editor(loaded);

      expect(shown(opened(note.getMarkdown()).getJSON())).toEqual(shown(note.getJSON()));
    },
  );
});

// TipTap 3.13's marked reads a block after a task's box as the block it is.
test.each(['- [x] > Complete', '- [x] # Heading', '- [ ] | A | B |\n  | - | - |\n  | X | Y |'])(
  'keeps the box of a task that opens with a block, in a document the editor can hold: %s',
  (markdown) => {
    const note = opened(markdown);
    const once = note.getMarkdown();

    expect(() => note.state.doc.check()).not.toThrow();
    expect(note.getText().trim()).toMatch(/^\[[ x]\]/);
    expect(saved(once)).toBe(once);
  },
);

describe('a link whose text holds brackets', () => {
  const marksOf = (note: Editor) => (note.getJSON().content![0]!.content ?? []).flatMap((child: JSONContent) => child.marks?.map((mark) => mark.type) ?? []);

  test.each([
    ['[\\[\\[Topic A\\]\\]](https://example.com)', '[[Topic A]]'],
    ['[\\[\\[n1|Topic A\\]\\]](https://example.com)', '[[n1|Topic A]]'],
    ['[\\[x\\]\\(y\\)](https://example.com)', '[x](y)'],
  ])('shows the brackets escaped in it as text, and is saved as it was: %s', (markdown, shows) => {
    const note = opened(markdown);

    expect(note.state.doc.child(0).textContent).toBe(shows);
    expect(marksOf(note)).toContain('link');
    expect(marksOf(note)).not.toContain('noteLink');
    expect(note.getMarkdown()).toBe(markdown);
  });

  test('keeps their backslashes where the link goes by an address below the text', () => {
    const note = opened('[a \\[b\\]][1]\n\n[1]: https://example.com');

    expect(note.state.doc.child(0).textContent).toBe('a [b]');
    expect(note.getMarkdown()).toBe('[a \\[b\\]](https://example.com)\n\n[1]: https://example.com');
  });
});

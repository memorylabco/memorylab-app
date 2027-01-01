import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Editor, type Extensions } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';

import { pageExtensions } from '../pages/pageExtensions';
import { noteExtensions } from './noteMarkdown';

// What a person copies from the web, Word and Google Docs, which v2 and the phone are both tested against.
const cases: { name: string; html: string; saved: string }[] = JSON.parse(
  readFileSync(resolve(__dirname, '../../../core/fixtures/pasted-text/cases.json'), 'utf8'),
);

// What a person copies as plain text, which v2 and the phone are both tested against.
const plainCases: { name: string; text: string; saved: string }[] = JSON.parse(
  readFileSync(resolve(__dirname, '../../../core/fixtures/pasted-text/plain.json'), 'utf8'),
);

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function pastedInto(extensions: Extensions, html: string) {
  const editor = new Editor({ element: document.createElement('div'), extensions, content: '' });
  editors.push(editor);
  editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
  return editor;
}

describe('pasted in a note', () => {
  it.each(cases)('means what it did: $name', ({ html, saved }) => {
    const note = pastedInto(noteExtensions(), html);
    const markdown = note.getMarkdown();
    const reopened = new Editor({ element: document.createElement('div'), extensions: noteExtensions(), content: markdown, contentType: 'markdown' });
    editors.push(reopened);

    expect(markdown).toBe(saved);
    expect(reopened.getText().trimEnd()).toBe(note.getText().trimEnd());
  });
});

describe('text pasted in a note', () => {
  const opened = (markdown: string) => {
    const editor = new Editor({ element: document.createElement('div'), extensions: noteExtensions(), content: markdown, contentType: 'markdown' });
    editors.push(editor);
    return editor;
  };
  const paste = (editor: Editor, text: string) => editor.view.pasteText(text, new Event('paste') as ClipboardEvent);
  const formula = '$$\np\n+ q\n$$';
  const pasteFormula = {
    'plain text': (editor: Editor) => paste(editor, formula),
    'a block for each line': (editor: Editor) =>
      editor.view.pasteHTML('<div>$$</div><div>p</div><div>+ q</div><div>$$</div>', new Event('paste') as ClipboardEvent),
    'a line break after each line': (editor: Editor) => editor.view.pasteHTML('$$<br>p<br>+ q<br>$$', new Event('paste') as ClipboardEvent),
  };

  it.each(plainCases)('is saved meaning what it did as plain text: $name', ({ text, saved }) => {
    const note = opened('');
    paste(note, text);
    const markdown = note.getMarkdown();

    expect(markdown).toBe(saved);
    expect(opened(markdown).getText().trimEnd()).toBe(note.getText().trimEnd());
  });

  describe.each(Object.entries(pasteFormula))('as %s', (_way, pasteIt) => {
    it.each([
      ['after a word', 'So', 3, `So\n\n${formula}`],
      ['between words', 'So hence', 4, `So \n\n${formula}\n\nhence`],
      ['after a heading', '# Energy', 7, `# Energy\n\n${formula}`],
      ['in an item', '- a\n- b', 4, '- a\n\n  $$\n  p\n  + q\n  $$\n- b'],
      ['in an empty item', '- a\n-', 7, '- a\n- $$\n  p\n  + q\n  $$'],
      ['in a quote', '> a', 3, '> a\n>\n> $$\n> p\n> + q\n> $$'],
      ['in bold text', '**ab**', 2, `**a**\n\n${formula}\n\n**b**`],
      ['in a table', '| A | B |\n| --- | --- |\n| c | d |', 4, '| $$ p + q $$A | B |\n| --- | --- |\n| c | d |'],
    ])('keeps a formula whole %s', (_, markdown, caret, saved) => {
      const note = opened(markdown);
      note.commands.setTextSelection(caret);
      pasteIt(note);

      expect(note.getMarkdown()).toBe(saved);
    });
  });

  it('keeps a formula whole in code', () => {
    const note = opened('```\na\n```');
    note.commands.setTextSelection(2);
    paste(note, formula);

    expect(note.getMarkdown()).toBe('```\na$$\np\n+ q\n$$\n```');
  });

  it('keeps a formula copied from a note whole', () => {
    const note = opened(`a\n\n${formula}\n\nb`);
    const { dom } = note.view.serializeForClipboard(note.state.doc.slice(0, note.state.doc.content.size, true));
    const other = opened('');
    other.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent);

    expect(other.getMarkdown()).toBe(`a\n\n${formula}\n\nb`);
  });

  it.each([
    ['an empty paragraph', '<p>$$</p><p>p</p><p><br></p><p>+ q</p><p>$$</p>', '$$\n\np\n\n\n\n+ q\n\n$$'],
    ['a paragraph Word left blank', '<p>$$</p><p>p</p><p>&nbsp;</p><p>+ q</p><p>$$</p>', '$$\n\np\n\n\u00a0\n\n+ q\n\n$$'],
    ['two line breaks', '<p>$$<br>p<br><br>+ q<br>$$</p>', '$$\np\n\n+ q\n$$'],
  ])('leaves dollar signs with %s between them as text', (_, html, text) => {
    const note = opened('');
    note.view.pasteHTML(html, new Event('paste') as ClipboardEvent);

    expect(note.getText()).toBe(text);
  });

  it('leaves dollar signs written as text in a note as text when copied', () => {
    const markdown = '\\$\\$  \np  \n\\+ q  \n\\$\\$';
    const note = opened(markdown);
    const { dom } = note.view.serializeForClipboard(note.state.doc.slice(0, note.state.doc.content.size, true));
    const other = opened('');
    other.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent);

    expect(other.getMarkdown()).toBe(markdown);
  });

  it.each([
    ['text', 'Test ', 'Test Other'],
    ['a formula', formula, `${formula}\n\nOther`],
  ])('leaves a link made in a formula elsewhere when %s is pasted', (_, text, above) => {
    const note = opened('Other\n\n$$\nx\n$$');
    note.chain().setTextSelection({ from: 11, to: 12 }).setLink({ href: 'https://example.com' }).setTextSelection(1).run();
    const below = note.getMarkdown().slice('Other'.length);
    paste(note, text);

    expect(below).toContain('[x](https://example.com)');
    expect(note.getMarkdown()).toBe(above + below);
  });

  it('leaves a link made in a formula on one line when a formula is pasted beside it', () => {
    const note = opened('Other $x$');
    note.chain().setTextSelection({ from: 8, to: 9 }).setLink({ href: 'https://example.com' }).setTextSelection(1).run();
    paste(note, '$a.in = x$ ');

    expect(note.getMarkdown()).toMatch(/^\$a\.in = x\$ Other .*\[x\]\(https:\/\/example\.com\)/);
  });

  it('leaves the caret after a formula, to type on from', () => {
    const note = opened('- a\n- b');
    note.commands.setTextSelection(4);
    paste(note, formula);
    note.view.dispatch(note.state.tr.insertText(' holds'));

    expect(note.getMarkdown()).toBe('- a\n\n  $$\n  p\n  + q\n  $$ holds\n- b');
  });
});

describe('a formula of many nested parts', () => {
  it('is read as fast as its size allows', () => {
    const nested = '<mrow>'.repeat(60) + '<msup><mi>x</mi><mn>2</mn></msup>' + '</mrow>'.repeat(60);

    expect(pastedInto(noteExtensions(), `<p>so <math>${nested}</math></p>`).getMarkdown()).toBe('so $x^{2}$');
  });
});

describe('pasted in a page', () => {
  it('keeps powers and indexes', () => {
    expect(pastedInto(pageExtensions, '<p>6.02 × 10<sup>23</sup> of H<sub>2</sub>O</p>').getText()).toBe('6.02 × 10²³ of H₂O');
  });
});

describe.each([
  ['a note', () => noteExtensions()],
  ['a page', () => pageExtensions],
])('copied from a table in %s', (_place, extensions) => {
  const table = '<table><tr><td>War</td><td>Years</td></tr><tr><td>First</td><td>264</td></tr></table>';

  // As the editor puts its own selection on the clipboard, pasted in the middle of a sentence.
  function copiedInto(first: string, last: string) {
    const source = pastedInto(extensions(), table);
    const { view, state } = source;
    const positions = [0, 0];
    state.doc.descendants((node, pos) => {
      if (node.text?.includes(first)) positions[0] = pos + node.text.indexOf(first);
      if (node.text?.includes(last)) positions[1] = pos + node.text.indexOf(last) + last.length;
    });
    const { dom } = view.serializeForClipboard(state.doc.slice(positions[0]!, positions[1]!, true));
    const editor = new Editor({ element: document.createElement('div'), extensions: extensions(), content: '<p>startend</p>' });
    editors.push(editor);
    editor.commands.setTextSelection(6);
    editor.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent);
    return editor;
  }

  it('a word goes into the sentence', () => {
    expect(copiedInto('First', 'First').getText()).toBe('startFirstend');
  });

  it('the whole table stays a block of its own', () => {
    const blocks = (copiedInto('War', '264').getJSON().content ?? []).map((block) => block.type);

    expect(blocks).toEqual(['paragraph', 'table', 'paragraph']);
  });
});

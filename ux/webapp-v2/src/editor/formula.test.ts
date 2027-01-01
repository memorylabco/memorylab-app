import { Editor, type JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { noteExtensions } from './noteMarkdown';

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function opened(content: string | JSONContent) {
  const element = document.body.appendChild(document.createElement('div'));
  const editor = new Editor({ element, extensions: noteExtensions(), content, ...(typeof content === 'string' && { contentType: 'markdown' as const }) });
  editors.push(editor);
  return editor;
}

const typed = (text: string) => opened({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

const drawn = (editor: Editor) => Array.from(editor.view.dom.querySelectorAll('.note-formula'), (formula) => formula.querySelector('annotation')?.textContent);

const blockTexts = (editor: Editor) => {
  const texts: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.isTextblock && node.content.size) texts.push(node.textContent);
  });
  return texts;
};

// KaTeX loads with the first formula.
const drawsAll = (editor: Editor, formulas: string[]) => vi.waitFor(() => expect(drawn(editor)).toEqual(formulas), { timeout: 10_000 });
const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

describe('a formula in a note', () => {
  it.each([
    ['between dollar signs', 'Take $x^2$ first.', ['x^2']],
    ['between two dollar signs', '$$F = ma$$', ['F = ma']],
    ['on lines of its own', '$$\nF = ma\n$$', ['F = ma']],
    ['between brackets, with a command', 'So \\(\\alpha_1\\) and \\[\\frac{1}{2}\\]', ['\\alpha_1', '\\frac{1}{2}']],
    ['with braces and stars markdown would read', '$\\{a_1 * b_2 * c_3\\}$', ['\\{a_1 * b_2 * c_3\\}']],
    ['with a line that starts as a list does', '$$\nx\n+ y\n- z\n$$', ['x\n+ y\n- z']],
    ['with lines of every other kind', '$$\nx\n= y\n=\n> z\n1. 2\n$$', ['x\n= y\n=\n> z\n1. 2']],
    ['with such a line, after a sentence and before another', 'So\n$$\nx\n+ y\n$$\nholds.', ['x\n+ y']],
    ['with such a line, in brackets and in cases', '\\[\nf = \\begin{cases} 1 \\\\\n- 1 \\end{cases}\n\\]', ['f = \\begin{cases} 1 \\\\\n- 1 \\end{cases}']],
    ['with such a line, before a list', '$$\nx\n+ y\n$$\n\n- a\n- b', ['x\n+ y']],
    ['with such a line, in a bulleted item', '- a\n\n  $$\n  x\n  + y\n  $$', ['x\n+ y']],
    ['with such a line, at the start of a bulleted item', '- $$\n  x\n  + y\n  $$\n- b', ['x\n+ y']],
    ['with such a line, at the start of an item in another', '- a\n  - $$\n    x\n    - y\n    $$', ['x\n- y']],
    ['with such a line, at the start of a numbered item', '1. $$\n   x\n   + y\n   $$\n2. b', ['x\n+ y']],
    ['with such a line, right below an item’s text', '- So\n  $$\n  x\n  + y\n  $$', ['x\n+ y']],
    ['with such a line, in an item in a quote', '> - $$\n>   x\n>   + y\n>   $$', ['x\n+ y']],
    ['without such a line, in an item that leaves its lines unindented', '- $$\nx\n= y\n$$\n- b', ['x\n= y']],
    ['with such a line, in a numbered item', '1. a\n\n   $$\n   x\n   + y\n   $$\n2. b', ['x\n+ y']],
    ['with a line that is a number, in a numbered item', '1. a\n\n   $$\n   x =\n   1. 2\n   $$\n2. b', ['x =\n1. 2']],
    ['with such a line, in a quote', '> $$\n> x\n> + y\n> $$', ['x\n+ y']],
    ['with such a line, above a table', '$$\nx\n+ y\n$$\n\n| A |\n| --- |\n| $z$ |', ['x\n+ y', 'z']],
    ['with backticks in its text', '$\\text{Press `Enter`}$', ['\\text{Press `Enter`}']],
    ['in a table', '| A |\n| --- |\n| $x^2$ |', ['x^2']],
    ['in bold text', '**Area $\\pi r^2$ here**', ['\\pi r^2']],
  ])('is drawn %s, and saved as it was written', async (_, markdown, formulas) => {
    const editor = opened(markdown);

    await drawsAll(editor, formulas);
    expect(editor.getMarkdown()).toBe(markdown);
  });

  it('is drawn once pasted over several lines as plain text', async () => {
    const editor = opened('');
    editor.view.pasteText('$$\np\n+ \\rho g h\n$$', new Event('paste') as ClipboardEvent);

    await drawsAll(editor, ['p\n+ \\rho g h']);
  });

  it('is drawn once pasted over several lines with formatting', async () => {
    const editor = opened('');
    editor.view.pasteHTML('<p>So</p><p>$$</p><p>p</p><p>+ \\rho g h</p><p>$$</p>', new Event('paste') as ClipboardEvent);

    await drawsAll(editor, ['p\n+ \\rho g h']);
  });

  it('is drawn once pasted on one line with an address in it', async () => {
    const editor = opened('');
    editor.view.pasteText('$a.in = x$', new Event('paste') as ClipboardEvent);

    await drawsAll(editor, ['a.in = x']);
  });

  it.each([
    ['at the top of the note', '', []],
    ['below a paragraph', 'Hello there.\n\n', ['Hello there.']],
    ['below a heading', '# Forces\n\n', ['Forces']],
    ['below a list', '- One\n\n', ['One']],
  ])('opens above a link’s address %s, with all its text and the text above', (_, above, texts) => {
    const editor = opened(`${above}$$\n1. One\n$$\n[a]: b\n| --- |`);

    expect(blockTexts(editor)).toEqual([...texts, '$$\n1. One\n$$', '[a]: b', '| --- |']);
    expect(blockTexts(opened(editor.getMarkdown()))).toEqual(blockTexts(editor));
  });

  it.each([
    ['a quote', (text: string) => text.replace(/^/gm, '> ')],
    ['a bulleted item', (text: string) => `- ${text.replace(/\n/g, '\n  ')}`],
    ['a numbered item', (text: string) => `1. ${text.replace(/\n/g, '\n   ')}`],
  ])('opens above a link’s address in %s, with all its text', (_, within) => {
    const editor = opened(within('$$\n1. One\n$$\n[a]: b\n| --- |'));

    // A numbered item's formula keeps the indent of its lines.
    expect(blockTexts(editor).join('\n').replace(/^ +/gm, '')).toBe('$$\n1. One\n$$\n[a]: b\n| --- |');
  });

  it.each([
    ['with no blank line below it', '- [ ] $$\n  x\n  + y\n  $$\n- [ ] b'],
    ['with text below it', '- [ ] $$\n  x\n  + y\n  $$\n\n  then\n- [ ] b'],
  ])('stays beside its task’s box, shown once, %s', (_, markdown) => {
    expect(blockTexts(opened(markdown))[0]).toBe('[ ] $$\nx\n+ y\n$$');
  });

  it.each(['+ y', '- y', '* y', '+', '=', '==', '-', '---', '***', '> y', '1. y', '1) y', '< y', 'a | b\n--- | ---', '| a |\n| - |'])(
    'keeps its bytes with a line of its own like %j, wherever that comes in it',
    (line) => {
      for (const inside of [line, `x\n${line}`, `${line}\ny`, `x\n${line}\ny`]) {
        const markdown = `$$\n${inside}\n$$`;
        const editor = opened(markdown);

        expect(editor.getMarkdown()).toBe(markdown);
        expect(editor.state.doc.childCount).toBe(1);
      }
    },
  );

  it.each([
    ['amounts of money', 'From $5 to $10, or US$5 and $6'],
    ['an amount before a dollar sign on its own', 'Between $5 and US$ rates'],
    ['an escaped dollar sign', 'Not \\$x$ here'],
    ['code', 'Run `echo $HOME$` now'],
    ['a code block', '```\n$x^2$\n```'],
    ['brackets a person typed', 'See \\[1\\] and \\(this\\)'],
  ])('is not drawn for %s', async (_, markdown) => {
    const editor = opened(`${markdown}\n\n$y$`);

    await drawsAll(editor, ['y']);
    expect(editor.getMarkdown()).toBe(`${markdown}\n\n$y$`);
  });

  it.each([
    ['a table', '| A |\n| --- |\n| $z$ |', 'table'],
    ['a list', '- a\n- b', 'bulletList'],
    ['a quote', '> a', 'blockquote'],
    ['a heading', '# a', 'heading'],
  ])('ends before %s right below it, whatever its lines start with', (_, below, type) => {
    for (const formula of ['$$\nx\n+ y\n$$', '$$\nx\n$$']) {
      const blocks = (opened(`${formula}\n${below}`).getJSON().content ?? []).map((block) => block.type);

      expect(blocks.slice(0, 2)).toEqual(['paragraph', type]);
    }
  });

  it('stays as its text when KaTeX can’t read it', async () => {
    const editor = opened('$y$ and $\\frac{1$');

    await drawsAll(editor, ['y']);
    expect(editor.view.dom.textContent).toContain('$\\frac{1$');
  });

  it('shows its source while the caret is in it, and is drawn again after', async () => {
    const editor = opened('Take $x^2$ first.');
    await drawsAll(editor, ['x^2']);
    editor.view.dom.focus();
    editor.commands.setTextSelection(8);
    await vi.waitFor(() => expect(drawn(editor)).toEqual([]));

    editor.commands.setTextSelection(1);
    await drawsAll(editor, ['x^2']);
  });

  // Where markdown would end the item, were the line not indented with it.
  it.each(['* y', '-', '1. y', '2) y', '# y', '#y', '---', '***', '```', '~~~', '<b>y</b>', '<!-- y'])(
    'at the start of a bulleted item is saved as it was written, with a line of %s',
    (line) => {
      const markdown = `- $$\n  x\n  ${line}\n  $$\n- b`;
      const editor = opened(markdown);

      expect(blockTexts(editor)).toEqual([`$$\nx\n${line}\n$$`, 'b']);
      expect(editor.getMarkdown()).toBe(markdown);
    },
  );

  // Markdown reads an item's text a line at a time, so it finds a link's address there that it wouldn't in a paragraph.
  it.each([
    ['at the start of a bulleted item', '- $$\nx\n[a]: b\n$$\n- c'],
    ['below a bulleted item’s text', '- c\n\n  $$\n  x\n  [a]: b\n  $$'],
    ['in an item in another', '- c\n  - $$\n  x\n  [a]: b\n  $$'],
  ])('with a line that looks like a link’s address stays whole %s', (_, markdown) => {
    const note = opened(markdown);

    expect(blockTexts(note).sort()).toEqual(['$$\nx\n[a]: b\n$$', 'c']);
    expect(note.getMarkdown()).toBe(markdown);
  });

  it('stays drawn in an item changed from a bulleted one to a numbered one', async () => {
    const editor = opened('- Sum: $$\n  x\n  + y\n  $$\n- b');
    editor.chain().setTextSelection(4).toggleOrderedList().run();

    const markdown = editor.getMarkdown();
    expect(markdown).toBe('1. Sum: $$\n   x\n   + y\n   $$\n2. b');
    const again = opened(markdown);
    await drawsAll(again, ['x\n+ y']);
    expect(again.getMarkdown()).toBe(markdown);
  });

  it('is saved as typed, though the text around it is escaped', async () => {
    const editor = typed('*Not italic* but $\\{x\\} \\, y$ is maths');
    const markdown = editor.getMarkdown();

    expect(markdown).toContain('$\\{x\\} \\, y$');
    expect(opened(markdown).getText()).toBe('*Not italic* but $\\{x\\} \\, y$ is maths');
    expect(opened(markdown).getMarkdown()).toBe(markdown);
  });

  it('typed in a note is drawn once the caret leaves it', async () => {
    const editor = opened('');
    editor.view.dom.focus();
    editor.view.dispatch(editor.state.tr.insertText('$x^2$'));
    await settled();
    expect(drawn(editor)).toEqual([]);

    editor.view.dispatch(editor.state.tr.insertText(' is'));
    await drawsAll(editor, ['x^2']);
  });
});

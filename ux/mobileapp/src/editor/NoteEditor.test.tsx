import fs from 'node:fs';
import path from 'node:path';
import { createRef } from 'react';
import type { Editor } from '@tiptap/core';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Dimensions, Platform } from 'react-native';
import { setPhoneAppearance } from '../test/fakes';
import { NoteEditor, type NoteEditorHandle } from './NoteEditor';

const { openPages }: typeof import('../../__mocks__/react-native-webview') = require('react-native-webview');

async function openNote(markdown: string) {
  const editor = createRef<NoteEditorHandle>();
  const view = await render(<NoteEditor ref={editor} markdown={markdown} />);
  await editor.current!.getMarkdown();
  const [page] = openPages;
  return { ...view, page, document: page.document };
}

// jsdom inherits colour but not font-family, so the family is looked up the tree as a browser does.
function fontFamilies(element: Element) {
  const window = element.ownerDocument.defaultView!;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const family = window.getComputedStyle(node).fontFamily;
    if (family) return family.split(',').map((name) => name.trim().replace(/^['"]|['"]$/g, ''));
  }
  return [];
}

function embeddedFonts(document: Document) {
  const { CSSRule } = document.defaultView!;
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .filter((rule): rule is CSSFontFaceRule => rule.type === CSSRule.FONT_FACE_RULE)
    .filter((rule) => /^url\(["']?data:/.test(rule.style.getPropertyValue('src')))
    .map((rule) => rule.style.getPropertyValue('font-family').replace(/^['"]|['"]$/g, ''));
}

test('shows body text in Open Sans, which the page carries so it needs no network', async () => {
  const { document } = await openNote('# Verbs\n\n**ser** and estar');

  const families = fontFamilies(document.querySelector('.ProseMirror p')!);
  expect(families[0]).toBe('Open Sans');
  expect(families).not.toContain('serif');
  expect(embeddedFonts(document)).toContain('Open Sans');
});

test('shows headings in Plus Jakarta Sans, which the page carries so it needs no network', async () => {
  const { document } = await openNote('# Verbs\n\n**ser** and estar');

  expect(fontFamilies(document.querySelector('.ProseMirror h1')!)[0]).toBe('Plus Jakarta Sans');
  expect(embeddedFonts(document)).toContain('Plus Jakarta Sans');
});

const schemes = [
  { scheme: 'light', ink: 'rgb(28, 26, 23)', background: 'rgb(246, 245, 242)', webView: '#F6F5F2' },
  { scheme: 'dark', ink: 'rgb(243, 239, 234)', background: 'rgb(18, 17, 16)', webView: '#121110' },
] as const;

test.each(schemes)('in $scheme mode shows the text in the $scheme colours', async ({ scheme, ink, background, webView }) => {
  setPhoneAppearance(scheme);
  const { document } = await openNote('# Verbs\n\n**ser** and estar');
  const window = document.defaultView!;

  expect(window.getComputedStyle(document.querySelector('.ProseMirror p')!).color).toBe(ink);
  expect(window.getComputedStyle(document.querySelector('.ProseMirror h1')!).color).toBe(ink);
  expect(window.getComputedStyle(document.body).backgroundColor).toBe(background);
  expect(screen.getByTestId('webview')).toHaveStyle({ backgroundColor: webView });
});

test.each([
  { scheme: 'light', border: 'rgb(228, 224, 217)' },
  { scheme: 'dark', border: 'rgb(52, 48, 43)' },
] as const)('in $scheme mode marks a quote down its left side and draws a rule, in the $scheme border colour', async ({ scheme, border }) => {
  setPhoneAppearance(scheme);
  const { document } = await openNote('> Mitochondria have two membranes.\n\n---\n\nAfter the quote.');
  const window = document.defaultView!;

  const quote = window.getComputedStyle(document.querySelector('.ProseMirror blockquote')!);
  expect(quote.borderLeftStyle).toBe('solid');
  expect(quote.borderLeftColor).toBe(border);
  expect(window.getComputedStyle(document.querySelector('.ProseMirror hr')!).borderTopColor).toBe(border);
});

test('takes the dark colours when the phone turns dark with the note open', async () => {
  const { document } = await openNote('Mitochondria have two membranes.');
  const paragraph = document.querySelector('.ProseMirror p')!;

  await act(() => setPhoneAppearance('dark'));

  await waitFor(() => expect(document.defaultView!.getComputedStyle(paragraph).color).toBe('rgb(243, 239, 234)'));
});

describe('at the phone’s text size', () => {
  const { window: phone, screen: phoneScreen } = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
  const setTextSize = (fontScale: number) => Dimensions.set({ window: { ...phone, fontScale }, screen: phoneScreen });
  afterEach(() => act(() => setTextSize(phone.fontScale)));
  afterEach(() => jest.restoreAllMocks());

  const note = '# Verbs\n\n### Irregular\n\n**ser** and estar\n\n```\nsoy\n```';

  /** Each block's font size and line height. */
  function sizes(document: Document) {
    return Object.fromEntries(
      ['p', 'h1', 'h3', 'pre'].map((tag) => {
        let node: Element | null = document.querySelector(`.ProseMirror ${tag}`);
        // jsdom inherits neither, so each is looked up the tree as a browser does.
        const styleOf = (property: 'fontSize' | 'lineHeight') => {
          for (let at = node; at; at = at.parentElement) {
            const value = document.defaultView!.getComputedStyle(at)[property];
            if (value && value !== 'normal') return parseFloat(value);
          }
        };
        return [tag, [styleOf('fontSize'), styleOf('lineHeight')]];
      }),
    );
  }
  const atDefault = { p: [16, 26], h1: [20, 28], h3: [17, 24], pre: [14, 21] };

  test('shows text, headings and code at the sizes the design gives them, at the default text size', async () => {
    setTextSize(1);
    const { document } = await openNote(note);

    expect(sizes(document)).toEqual(atDefault);
  });

  test('grows text, headings and code with an iPhone’s text size, and again when it changes with the note open', async () => {
    setTextSize(1.5);
    const { document } = await openNote(note);
    expect(sizes(document)).toEqual({ p: [24, 39], h1: [30, 42], h3: [25.5, 36], pre: [21, 31.5] });

    await act(() => setTextSize(2));

    await waitFor(() => expect(sizes(document)).toEqual({ p: [32, 52], h1: [40, 56], h3: [34, 48], pre: [28, 42] }));
  });

  test('grows no text past the largest the rest of the app shows, so a long word fits across a small iPhone', async () => {
    setTextSize(3.571);
    const { document } = await openNote(note);

    expect(Object.values(sizes(document)).map(([size]) => size)).toEqual([48, 48, 48, 48]);
  });

  test('leaves the sizes to Android, whose web views grow text themselves', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    setTextSize(2);
    const { document } = await openNote(note);

    expect(sizes(document)).toEqual(atDefault);
  });
});

// What v1's note editor saved, recorded from its copy of these extensions.
const fixtures = path.join(__dirname, '../../editor-web/extensions/__fixtures__/note-markdown');
const read = (file: string) => fs.readFileSync(path.join(fixtures, file), 'utf8');

const notes = fs
  .readdirSync(fixtures)
  .filter((file) => /^[^.]+\.md$/.test(file))
  .map((file) => {
    const name = file.slice(0, -'.md'.length);
    // What v1 saves after reading its own note again, or what the phone saves where it differs from v1.
    const resaved = [`${name}.phone.md`, `${name}.reloaded.md`].find((other) => fs.existsSync(path.join(fixtures, other)));
    return { name, markdown: read(file), saves: read(resaved ?? file) };
  });

test.each(notes)('saves $name as v1 saves it after reading it, unless its fixture says otherwise', async ({ markdown, saves }) => {
  const editor = createRef<NoteEditorHandle>();
  await render(<NoteEditor ref={editor} markdown={markdown} />);

  expect(await editor.current!.getMarkdown()).toBe(saves);
});

// The notes v1, v2 and the phone are all tested against.
const sharedNotes = path.join(__dirname, '../../../core/fixtures/note-markdown');

const shared = fs
  .readdirSync(sharedNotes)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ name: file.slice(0, -'.md'.length), markdown: fs.readFileSync(path.join(sharedNotes, file), 'utf8') }));

test.each(shared)('saves the shared note $name unchanged', async ({ markdown }) => {
  const editor = createRef<NoteEditorHandle>();
  await render(<NoteEditor ref={editor} markdown={markdown} />);

  expect(await editor.current!.getMarkdown()).toBe(markdown);
});

test('shows a backslash-escaped character without its backslash', async () => {
  const editor = createRef<NoteEditorHandle>();
  await render(<NoteEditor ref={editor} markdown={'2 \\* 3 in C:\\\\Users'} />);
  await editor.current!.getMarkdown();

  const [page] = openPages;
  expect(page.document.querySelector('.ProseMirror p')!.textContent).toBe('2 * 3 in C:\\Users');
});

// What a person types, which v2's notes and pages and the phone are all tested against.
const typedFormatting = path.join(__dirname, '../../../core/fixtures/typed-formatting');
const typedFixture = (name: string) => JSON.parse(fs.readFileSync(path.join(typedFormatting, name), 'utf8'));
const staysText: string[] = typedFixture('stays-text.json');
const formats: { typed: string; saved: string }[] = typedFixture('formats.json');

function press(editor: Editor, key: string, modifiers: KeyboardEventInit = {}) {
  const { KeyboardEvent } = editor.view.dom.ownerDocument.defaultView!;
  editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
}

// As keystrokes reach the page's editor: through its text input handlers, or inserted as typed if none takes them.
function typeIn(editor: Editor, text: string) {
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

const asText = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

describe('typed in a note', () => {
  let editor: Editor;

  // Each opens the page the phone ships, so one is typed in over and over.
  const inOneNote = async (check: () => void) => {
    const { document } = await openNote('');
    editor = (document.querySelector('.ProseMirror') as Element & { editor: Editor }).editor;
    await act(async () => check());
  };
  const cleared = () => editor.chain().clearContent().focus('end').run();

  test('stays as typed, and undoes and erases formatting to what was typed', async () => {
    await inOneNote(() => {
      for (const text of staysText) {
        cleared();
        typeIn(editor, text);
        expect(editor.getJSON()).toEqual(asText(text));
      }
      for (const typed of ['*word*', '**two words**', '_word_', '~~gone~~', '# ', '- ', '3. ', '> ', '``` ']) {
        for (const takeBack of [() => press(editor, 'z', { ctrlKey: true }), () => press(editor, 'Backspace')]) {
          cleared();
          typeIn(editor, typed);
          expect(editor.getJSON()).not.toEqual(asText(typed));
          takeBack();
          expect(editor.getJSON()).toEqual(asText(typed));
        }
      }
    });
  });

  test.each([
    ['_snake_', 'case', '<p>_snake_case</p>'],
    ['_word_\n', '東京', '<p><em>word</em></p><p>東京</p>'],
  ])('puts markers back only where composed text runs on from them: %j then %s', async (typed, composed, html) => {
    await inOneNote(() => {
      cleared();
      typeIn(editor, typed);
      editor.view.dispatch(editor.state.tr.insertText(composed));
      const { CompositionEvent } = editor.view.dom.ownerDocument.defaultView!;
      editor.view.dom.dispatchEvent(new CompositionEvent('compositionend', { data: composed, bubbles: true }));
    });

    // The editor reads what was composed in a task of its own.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(editor.getHTML()).toBe(html);
  });

  test('is formatted as the web formats it', async () => {
    await inOneNote(() => {
      for (const { typed, saved } of formats) {
        cleared();
        typeIn(editor, typed);
        expect({ typed, saved: editor.getMarkdown() }).toEqual({ typed, saved });
      }
    });
  });
});

describe('in a note with no text', () => {
  async function newNote() {
    const editor = createRef<NoteEditorHandle>();
    await render(<NoteEditor ref={editor} markdown="" />);
    await editor.current!.getMarkdown();
    const page = ([...openPages][0].document.querySelector('.ProseMirror') as Element & { editor: Editor }).editor;
    return { handle: editor.current!, page };
  }

  const blocks = [
    { format: 'heading', saved: '## dot' },
    { format: 'bulletList', saved: '- dot' },
    { format: 'orderedList', saved: '1. dot' },
    { format: 'codeBlock', saved: '```\ndot\n```' },
  ] as const;

  test.each(blocks)('$format chosen from the toolbar formats what is typed next, with nothing selected', async ({ format, saved }) => {
    const { handle, page } = await newNote();

    await act(async () => handle.toggle(format));
    expect(page.state.selection).toMatchObject({ empty: true });
    await act(async () => typeIn(page, 'dot'));

    expect(await handle.getMarkdown()).toBe(saved);
  });

  test.each(blocks)('$format does the same once the title’s Return key has put the cursor in the text', async ({ format, saved }) => {
    const { handle, page } = await newNote();

    await act(async () => handle.focus());
    await act(async () => handle.toggle(format));
    await act(async () => typeIn(page, 'dot'));

    expect(await handle.getMarkdown()).toBe(saved);
  });

  test('markdown typed first is formatted', async () => {
    const { handle, page } = await newNote();

    await act(async () => typeIn(page, '> dot'));

    expect(await handle.getMarkdown()).toBe('> dot');
  });

  test.each(['bold', 'italic'] as const)('%s chosen from the toolbar formats what is typed next', async (format) => {
    const { handle, page } = await newNote();

    await act(async () => handle.toggle(format));
    await act(async () => typeIn(page, 'dot'));

    expect(await handle.getMarkdown()).toBe(format === 'bold' ? '**dot**' : '*dot*');
  });
});

// What a person copies from the web, Word and Google Docs, which v2 and the phone are both tested against.
const pastedText: { name: string; html: string; saved: string }[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../../core/fixtures/pasted-text/cases.json'), 'utf8'),
);

test('keeps what is pasted meaning what it did', async () => {
  const { page, document } = await openNote('');
  const { editor } = document.querySelector('.ProseMirror') as Element & { editor: Editor };

  await act(async () => {
    for (const { name, html, saved } of pastedText) {
      editor.chain().clearContent().focus('end').run();
      editor.view.pasteHTML(html, new page.Event('paste') as ClipboardEvent);
      expect({ name, saved: editor.getMarkdown() }).toEqual({ name, saved });
    }
  });
});

// What a person copies as plain text, which v2 and the phone are both tested against.
const plainText: { name: string; text: string; saved: string }[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../../core/fixtures/pasted-text/plain.json'), 'utf8'),
);

test.each(plainText)('keeps what is pasted as plain text meaning what it did: $name', async ({ text, saved }) => {
  const { page, document } = await openNote('');
  const { editor } = document.querySelector('.ProseMirror') as Element & { editor: Editor };

  await act(async () => editor.view.pasteText(text, new page.Event('paste') as ClipboardEvent));

  expect(editor.getMarkdown()).toBe(saved);
});

test.each([
  ['after a word', 'So', 3, 'So\n\n$$\np\n+ q\n$$'],
  ['after a heading', '# Energy', 7, '# Energy\n\n$$\np\n+ q\n$$'],
  ['in an item', '- a\n- b', 4, '- a\n\n  $$\n  p\n  + q\n  $$\n- b'],
])('keeps a formula pasted %s whole', async (_, markdown, caret, saved) => {
  const { page, document } = await openNote(markdown);
  const { editor } = document.querySelector('.ProseMirror') as Element & { editor: Editor };

  const paste = new page.Event('paste') as ClipboardEvent;
  const ways = [
    () => editor.view.pasteText('$$\np\n+ q\n$$', paste),
    () => editor.view.pasteHTML('<div>$$</div><div>p</div><div>+ q</div><div>$$</div>', paste),
    () => editor.view.pasteHTML('$$<br>p<br>+ q<br>$$', paste),
  ];

  for (const pasteIt of ways) {
    await act(async () => {
      editor.chain().setContent(markdown, { contentType: 'markdown' }).setTextSelection(caret).run();
      pasteIt();
    });

    expect(editor.getMarkdown()).toBe(saved);
  }
});

test('keeps a table copied from a note a table, and a word of one a word', async () => {
  const { page, document } = await openNote('| War | Years |\n| --- | --- |\n| First | 264 |');
  const { editor } = document.querySelector('.ProseMirror') as Element & { editor: Editor };
  const copied = (from: number, to: number) => editor.view.serializeForClipboard(editor.state.doc.slice(from, to, true)).dom.innerHTML;
  const word = copied(33, 38);
  const table = copied(1, 46);

  const pastedInto = async (html: string) => {
    await act(async () => {
      editor.chain().setContent('<p>startend</p>').setTextSelection(6).run();
      editor.view.pasteHTML(html, new page.Event('paste') as ClipboardEvent);
    });
    return editor.getMarkdown();
  };

  expect(await pastedInto(word)).toBe('startFirstend');
  expect(await pastedInto(table)).toBe('start\n\n| War | Years |\n| --- | --- |\n| First | 264 |\n\nend');
});

test('reports the markdown of a note the user edits', async () => {
  const editor = createRef<NoteEditorHandle>();
  const onChange = jest.fn();
  await render(<NoteEditor ref={editor} markdown={'# Verbs\n\n**ser** and estar'} onChange={onChange} />);
  await editor.current!.getMarkdown();

  const [page] = openPages;
  const text = page.document.querySelector('.ProseMirror p')!.lastChild as Text;
  text.data += ' and haber';

  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('# Verbs\n\n**ser** and estar and haber'), {
    timeout: 5000,
  });
});

test.each(['2 \\* 3, a \\ alone and *not italic*', '# not a heading, [[not a note link]] and 1. not a list'])(
  'opens text dictated into a note again as it was dictated: %s',
  async (dictated) => {
    const editor = createRef<NoteEditorHandle>();
    const onChange = jest.fn();
    const view = await render(<NoteEditor ref={editor} markdown="" onChange={onChange} />);
    await editor.current!.getMarkdown();
    editor.current!.insertDictation(dictated);
    await waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 5000 });
    const saved: string = onChange.mock.lastCall[0];
    await view.unmount();

    const { document } = await openNote(saved);

    const blocks = Array.from(document.querySelector('.ProseMirror')!.children, (block) => [block.tagName, block.textContent]);
    expect(blocks).toEqual([['P', dictated]]);
    expect(document.querySelector('.ProseMirror :is(em, strong, s, a, code, [data-note-id])')).toBeNull();
  },
  15000,
);

test.each(['*not italic*', '**not bold** and ~~not struck~~'])(
  'opens text pasted into a note again as it was pasted, as plain text: %s',
  async (pasted) => {
    const editor = createRef<NoteEditorHandle>();
    const onChange = jest.fn();
    const view = await render(<NoteEditor ref={editor} markdown="" onChange={onChange} />);
    await editor.current!.getMarkdown();
    const [page] = openPages;
    // TipTap keeps its editor on the element it edits.
    const { editor: pageEditor } = page.document.querySelector('.ProseMirror') as unknown as { editor: Editor };
    await act(async () => pageEditor.view.pasteText(pasted, new page.Event('paste') as ClipboardEvent));
    await waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 5000 });
    const saved: string = onChange.mock.lastCall[0];
    await view.unmount();

    const { document } = await openNote(saved);

    const blocks = Array.from(document.querySelector('.ProseMirror')!.children, (block) => [block.tagName, block.textContent]);
    expect(blocks).toEqual([['P', pasted]]);
    expect(document.querySelector('.ProseMirror :is(em, strong, s, a, code, [data-note-id])')).toBeNull();
  },
  15000,
);

test('saves a table pasted into a note as a markdown table, with the text around it as it was', async () => {
  const editor = createRef<NoteEditorHandle>();
  const onChange = jest.fn();
  await render(<NoteEditor ref={editor} markdown="" onChange={onChange} />);
  await editor.current!.getMarkdown();
  const [page] = openPages;
  const { editor: pageEditor } = page.document.querySelector('.ProseMirror') as unknown as { editor: Editor };

  await act(async () =>
    pageEditor.view.pasteHTML(
      `<h2>Wars</h2><p>Rome fought <strong>three</strong> wars.</p>
<table><tr><th>War</th><th>Years</th></tr><tr><td>First</td><td>264-241 BC</td></tr>
<tr><td><a href="https://example.com">Second</a></td><td>218 | 201 BC</td></tr></table><ul><li>Carthage</li></ul>`,
      new page.Event('paste') as ClipboardEvent,
    ),
  );

  await waitFor(
    () =>
      expect(onChange).toHaveBeenLastCalledWith(
        '## Wars\n\nRome fought **three** wars.\n\n| War | Years |\n| --- | --- |\n| First | 264-241 BC |\n| Second | 218 \\| 201 BC |\n\n- Carthage',
      ),
    { timeout: 5000 },
  );
}, 15000);

test('keeps a table pasted alone over text in a paragraph as a block of its own', async () => {
  const editor = createRef<NoteEditorHandle>();
  const onChange = jest.fn();
  await render(<NoteEditor ref={editor} markdown="hello world" onChange={onChange} />);
  await editor.current!.getMarkdown();
  const [page] = openPages;
  const { editor: pageEditor } = page.document.querySelector('.ProseMirror') as unknown as { editor: Editor };

  await act(async () => {
    pageEditor.commands.setTextSelection({ from: 6, to: 7 });
    pageEditor.view.pasteHTML(
      '<table><tr><td>A</td><td>B</td></tr><tr><td>X</td><td>Y</td></tr></table>',
      new page.Event('paste') as ClipboardEvent,
    );
  });

  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('hello\n\n| A | B |\n| --- | --- |\n| X | Y |\n\nworld'), {
    timeout: 5000,
  });
}, 15000);

test.each([
  { last: 'a list', markdown: 'Verbs:\n\n- ser\n- estar' },
  { last: 'a numbered list', markdown: 'Verbs:\n\n1. ser\n2. estar' },
  { last: 'a code block', markdown: 'Verbs:\n\n```\nser\n```' },
  { last: 'a quote', markdown: 'Verbs:\n\n> ser and estar' },
  { last: 'a rule', markdown: 'Verbs:\n\n---' },
])('keeps a note ending in $last as it was once the user taps into it', async ({ markdown }) => {
  const editor = createRef<NoteEditorHandle>();
  await render(<NoteEditor ref={editor} markdown={markdown} />);
  await editor.current!.getMarkdown();
  const [page] = openPages;

  await act(async () => page.document.querySelector<HTMLElement>('.ProseMirror')!.focus());

  expect(await editor.current!.getMarkdown()).toBe(markdown);
});

test('reports a note ending in a list as the user leaves it after typing at its end', async () => {
  const editor = createRef<NoteEditorHandle>();
  const onChange = jest.fn();
  await render(<NoteEditor ref={editor} markdown={'Verbs:\n\n- ser\n- estar'} onChange={onChange} />);
  await editor.current!.getMarkdown();

  const [page] = openPages;
  const text = page.document.querySelector('.ProseMirror li:last-child p')!.lastChild as Text;
  text.data += '!';

  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('Verbs:\n\n- ser\n- estar!'), { timeout: 3000 });
});

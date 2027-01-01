---
settles: "which editor the phone uses for notes, how note markdown gets in and out of it, and what note markdown does not survive a save and reload"
issue: [67, 58, 330, 149, 538, 557, 598, 616]
recorded: 2026-12-31
versions: { "@10play/tentap-editor": 1.1.0, "@tiptap/*": 3.13.0, "react-native-webview": 14.0.1, react: 19.3.0, expo: 58 }
recheck-when: 10tap upgrades, the web upgrades TipTap, or v1's InlineEditor.jsx or noteContent.js gains an extension with a schema or markdown rules
---

# The phone edits notes in 10tap, built from the web's TipTap

## Intent

- Can a TipTap editor on React Native open a note the web wrote and save markdown the web reads back unchanged?
- How does markdown get in and out of it?
- What does not round-trip?

## Decisions

- **Use 10tap with a custom WebView page, built from 10tap's source.** 10tap 1.1 runs TipTap 3, so `@tiptap/markdown` loads in its WebView. Its published web entry, `@10play/tentap-editor/web`, has its own copy of TipTap built in. A second copy beside the web's breaks the editor, so the page is built from 10tap's source against the one TipTap the web uses.
- **Build the page's schema from `noteContentExtensions()` in `ux/mobileapp/editor-web/extensions/noteContent.js`, a copy of v1's.** v1's `InlineEditor.jsx` builds from the original, so the phone reads and writes markdown as v1 does while the two stay alike. Three exceptions: the phone writes no empty paragraphs at a note's end, and v1 writes them as a trailing blank line (unverified). The phone indents what is under a numbered item by its marker's width, and v1 by two spaces, which markdown reads as outside the item. The phone escapes markdown characters the user typed as text, and v1 writes them unescaped, so they reopen there as formatting. 10tap's bridges are kept for their commands but lose their own TipTap extensions in the page.
- **Pass markdown in as `initialContent` and get it back with the `MarkdownBridge`.** The page loads `toNoteEditorContent(initialContent)` with `contentType: 'markdown'`. `getMarkdown()` asks the page for `editor.getMarkdown()`. `NoteEditor` exposes it as a ref and calls `onChange(markdown)` on every edit.
- **Keep every `@tiptap/*` package at the web's version, pinned exactly in `ux/mobileapp/package.json`.** Left to npm, 10tap's ranges pulled in TipTap 3.35 and newer ProseMirror for the web as well.

## Needs your input

Nothing.

## Reference

- Page source: `ux/mobileapp/editor-web/index.tsx`, built by `npm run editor:build` into `ux/mobileapp/src/editor/editorHtml.js`. The file is not committed. `start`, `ios`, `android`, `test`, `typecheck` and `export` build it first.
- Vite aliases `@10play/tentap-editor` to `node_modules/@10play/tentap-editor/src/webEditorUtils/index.ts`, and dedupes `react` and `react-dom` to the app's React 19. `@tiptap/react` sits at the repository root, beside a React 18.
- Bridge protocol: native sends `get-markdown` with a `messageId`. The page replies `send-markdown-back` with `{ content, messageId }`.
- Fixtures: `ux/mobileapp/editor-web/extensions/__fixtures__/note-markdown/`, recorded from v1's extensions. Each `<name>.md` is what v1 saves for a case. A `<name>.reloaded.md` is what v1 saves after reloading a lossy case. The phone test expects the same, unless a `<name>.phone.md` says what the phone saves instead.
- Shared fixtures: `ux/core/fixtures/note-markdown/`. The web and the phone save each byte for byte, as v2 does.
- `noteContentExtensions()` replaces StarterKit's code block and ordered list. TipTap 3.13's own write every code block with a three-backtick fence and every ordered list from `1.`.
- The editor shows a table and a link's definition as the markdown they were written in, in a block of their own that saves them unchanged, and an image and a task's box as their markdown text. A table pasted as HTML becomes such a block, holding its cells' text.
- TipTap 3.13 reads with marked 15, which drops a link's definition after reading it and a task's box, so the page reads definitions with a tokenizer of its own and takes a box from the item's markdown. A definition inside a list or a quote isn't found by the links that use it, which then show as text (unverified).
- A list item opens with a paragraph in TipTap's schema, so an item that opens with a code block or a table gets an empty one, saved as the marker alone on its line. TipTap reads a numbered list's items with its own tokenizer, not the list item's reader, so the list's reader does this for them. That tokenizer takes two spaces off every line under an item, whatever its indent, and gives every number below an item to it, which lost text. `numberedListTokenizer` in `ux/core` keeps which lines it takes as the list and reads each item's blocks again from their own lines, so a list indented two spaces, as v1 writes it, and one indented the marker's width both open nested.
- `getMarkdown()` writes with `writeNoteMarkdown` from `ux/core`, as v2 does. It writes escapes it loaded back as they were, and escapes text the user typed only in the blocks where markdown would otherwise read it as formatting.
- A linked note's title is read in as HTML, not markdown, so `getMarkdown()` writes it as it is, never escaped.
- `TypedMarkdown` replaces TipTap's rules for markdown as it is typed or pasted, as in v2: TipTap's own took the asterisks out of `5 * 3 = 15 and 2 * 4 = 8`. `typedMarkdown.ts` in `ux/core` says what is formatted, and leaves sums, code and names such as `__init__` as typed. Undo gives back what was typed. Markdown pasted as plain text stays text, except that an address becomes a link.
- Not round-tripped, on the web or the phone: empty paragraphs, which collapse to one blank line; spaces and tabs at a block's start or end; brackets in a web link's text. Kept in meaning but rewritten: `*` and `+` bullets, `1)` numbers, setext headings, tilde and indented code, reference links (written inline), and a blank line put between two definitions on consecutive lines.
- Empty paragraphs at a note's end come from TipTap's `TrailingNode`, which adds one after a last list, code block, quote or rule on the first transaction, even a focus.

## Limits

- Nothing ran on a device or simulator. The tests run the built page in jsdom through a fake `react-native-webview`, not in WKWebView or Android System WebView. The page targets ES2015 and keeps 10tap's polyfills for old Android WebViews.
- Typing, selection, the keyboard and a toolbar were not tested. Two tests edit a text node and check `onChange`.
- The placeholder is not in the phone's page. It has no schema, so markdown is unaffected. The page puts an AI rewrite in the note with `ux/core`'s `rewrite.ts`, as v2 does. The app imports only types from it, as it carries no ProseMirror. The page tells the app of a `[[` being typed, and the app offers the notes.

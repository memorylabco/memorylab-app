---
settles: "which editor the phone uses for notes, how note markdown gets in and out of it, and what note markdown does not survive a save and reload"
issue: [67, 58]
recorded: 2026-11-29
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
- **Build the page's schema from `noteContentExtensions()` in `ux/mobileapp/editor-web/extensions/noteContent.js`, a copy of v1's.** v1's `InlineEditor.jsx` builds from the original, so the phone reads and writes markdown exactly as v1 does while the two stay alike. 10tap's bridges are kept for their commands but lose their own TipTap extensions in the page.
- **Pass markdown in as `initialContent` and get it back with the `MarkdownBridge`.** The page loads `toNoteEditorContent(initialContent)` with `contentType: 'markdown'`. `getMarkdown()` asks the page for `editor.getMarkdown()`. `NoteEditor` exposes it as a ref and calls `onChange(markdown)` on every edit.
- **Keep every `@tiptap/*` package at the web's version, pinned exactly in `ux/mobileapp/package.json`.** Left to npm, 10tap's ranges pulled in TipTap 3.35 and newer ProseMirror for the web as well.

## Needs your input

- **Escaping in the web's editor, which the phone inherits.** Text typed between backticks, and text typed in angle brackets, is saved as written. On the next load it is read as code (which the web's schema leaves out) or as HTML, and lost. AI answers with inline code lose that text the same way. Recommendation: fix it in the web's editor, where both sides take it from. It is filed separately.

## Reference

- Page source: `ux/mobileapp/editor-web/index.tsx`, built by `npm run editor:build` into `ux/mobileapp/src/editor/editorHtml.js`. The file is not committed. `start`, `ios`, `android`, `test`, `typecheck` and `export` build it first.
- Vite aliases `@10play/tentap-editor` to `node_modules/@10play/tentap-editor/src/webEditorUtils/index.ts`, and dedupes `react` and `react-dom` to the app's React 19. `@tiptap/react` sits at the repository root, beside a React 18.
- Bridge protocol: native sends `get-markdown` with a `messageId`. The page replies `send-markdown-back` with `{ content, messageId }`.
- Fixtures: `ux/mobileapp/editor-web/extensions/__fixtures__/note-markdown/`, recorded from v1's extensions. Each `<name>.md` is what v1 saves for a case. A `<name>.reloaded.md` is what v1 saves after reloading a lossy case. The phone test expects the same.
- Shared fixtures: `ux/core/fixtures/note-markdown/`. The web and the phone save each byte for byte, as v2 does.
- `noteContentExtensions()` replaces StarterKit's code block and ordered list. TipTap 3.13's own write every code block with a three-backtick fence and every ordered list from `1.`.
- Not round-tripped, on the web or the phone:
  - backticks or angle brackets typed as text (lost on reload)
  - empty paragraphs (collapse to one blank line)

## Limits

- Nothing ran on a device or simulator. The tests run the built page in jsdom through a fake `react-native-webview`, not in WKWebView or Android System WebView. The page targets ES2015 and keeps 10tap's polyfills for old Android WebViews.
- `expo export` bundled the editor only when a route imported it. No screen uses it yet.
- Typing, selection, the keyboard and a toolbar were not tested. One test edits a text node and checks `onChange`.
- `WikiLink`'s `[[` suggestions, the placeholder and the AI co-writer are not in the phone's page. They have no schema, so markdown is unaffected.

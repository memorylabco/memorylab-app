import { typedLink, type LinkQuery } from '@memorylab/core';
import type { Editor } from '@tiptap/core';
import type {} from '@tiptap/extension-code-block';
import type {} from '@tiptap/markdown';
import {
  BoldBridge,
  BridgeExtension,
  BulletListBridge,
  CoreBridge,
  HardBreakBridge,
  HeadingBridge,
  HistoryBridge,
  ItalicBridge,
  LinkBridge,
  ListItemBridge,
  OrderedListBridge,
  StrikeBridge,
  UnderlineBridge,
} from '@10play/tentap-editor';

enum MarkdownActionType {
  GetMarkdown = 'get-markdown',
  SendMarkdownToNative = 'send-markdown-back',
}

type MarkdownMessage =
  | { type: MarkdownActionType.GetMarkdown; payload: { messageId: string } }
  | { type: MarkdownActionType.SendMarkdownToNative; payload: { content: string; messageId: string } };

export type MarkdownEditorInstance = { getMarkdown: () => Promise<string> };

export const MarkdownBridge = new BridgeExtension<object, MarkdownEditorInstance, MarkdownMessage>({
  forceName: 'markdown',
  onBridgeMessage: (editor: Editor, message, sendMessageBack) => {
    if (message.type !== MarkdownActionType.GetMarkdown) return false;
    sendMessageBack({
      type: MarkdownActionType.SendMarkdownToNative,
      payload: { content: editor.getMarkdown(), messageId: message.payload.messageId },
    });
    return true;
  },
  extendEditorInstance: (_send, _webView, _state, _setState, _platform, context) => ({
    getMarkdown: () => context!.rpc<string>({ type: MarkdownActionType.GetMarkdown }),
  }),
});

type CodeBlockMessage = { type: 'toggle-code-block' };

export type CodeBlockEditorInstance = { toggleCodeBlock: () => void };

export type CodeBlockEditorState = { isCodeBlockActive: boolean };

/** The web's Code button makes a block. 10tap's own bridge for code marks words in a line. */
export const CodeBlockBridge = new BridgeExtension<CodeBlockEditorState, CodeBlockEditorInstance, CodeBlockMessage>({
  forceName: 'codeBlock',
  onBridgeMessage: (editor: Editor, message) => {
    if (message.type !== 'toggle-code-block') return false;
    editor.chain().focus().toggleCodeBlock().run();
    return true;
  },
  extendEditorInstance: (sendBridgeMessage) => ({ toggleCodeBlock: () => sendBridgeMessage({ type: 'toggle-code-block' }) }),
  extendEditorState: (editor: Editor) => ({ isCodeBlockActive: editor.isActive('codeBlock') }),
});

type DictationMessage = { type: 'insert-dictation'; payload: { text: string } };

export type DictationEditorInstance = { insertDictation: (text: string) => void };

export const DictationBridge = new BridgeExtension<object, DictationEditorInstance, DictationMessage>({
  forceName: 'dictation',
  onBridgeMessage: (editor: Editor, message) => {
    if (message.type !== 'insert-dictation') return false;
    const { state } = editor;
    const { schema, selection } = state;
    const { $from, from } = selection;
    const before = state.doc.textBetween(Math.max(0, from - 1), from, '\n', '\n');
    const tr = state.tr;
    if (before && !/\s/.test(before)) tr.replaceSelectionWith(schema.text(' ', $from.marks()), false);
    // Plain text nodes, so the words are never read as HTML, carrying the marks the user turned on.
    tr.replaceSelectionWith(schema.text(message.payload.text, state.storedMarks ?? $from.marks()), false);
    editor.view.dispatch(tr);
    return true;
  },
  extendEditorInstance: (sendBridgeMessage) => ({
    insertDictation: (text: string) => sendBridgeMessage({ type: 'insert-dictation', payload: { text } }),
  }),
});

/** What the page sends when a link to a note is tapped. */
export const openNoteLink = 'open-note-link';

export type TappedNoteLink = { noteId: string; title: string };

type NoteLinkMessage =
  | { type: 'insert-note-link'; payload: { noteId: string; title: string } }
  | { type: 'link-typed-text'; payload: { noteId: string; title: string } }
  | { type: 'start-note-link' };

export type NoteLinkEditorInstance = {
  /** Adds a link to another note at the end of the note. */
  insertNoteLink: (noteId: string, title: string) => void;
  /** Puts a link in place of the `[[` being typed and the text after it. */
  linkTypedText: (noteId: string, title: string) => void;
  /** Types `[[` at the cursor, before any selected text. */
  startNoteLink: () => void;
};

/** The `[[` being typed, with how far down the page its line ends. */
export type NoteLinkEditorState = { typedLink: (LinkQuery & { bottom: number }) | null };

/** A link in the form the web's NoteLink reads. */
const linkTo = ({ noteId, title }: { noteId: string; title: string }) => [
  { type: 'text', text: '[[', marks: [{ type: 'noteLinkBracket', attrs: { side: 'open' } }] },
  { type: 'text', text: title, marks: [{ type: 'noteLink', attrs: { noteId } }] },
  { type: 'text', text: ']]', marks: [{ type: 'noteLinkBracket', attrs: { side: 'close' } }] },
];

function addLinkAtEnd(editor: Editor, link: ReturnType<typeof linkTo>) {
  const { doc } = editor.state;
  const last = doc.lastChild;
  if (last?.type.name === 'paragraph') {
    const spaced = last.textContent && !/\s$/.test(last.textContent) ? [{ type: 'text', text: ' ' }, ...link] : link;
    editor.commands.insertContentAt(doc.content.size - 1, spaced);
  } else {
    editor.commands.insertContentAt(doc.content.size, { type: 'paragraph', content: link });
  }
}

function startLink(editor: Editor) {
  const { doc, selection } = editor.state;
  const { from, to, $from } = selection;
  const start = editor.chain().focus();
  // In code, and after a [[ already typed, it would start nothing.
  if (!$from.parent.type.spec.code && !typedLink(selection)) {
    start.insertContentAt({ from, to }, { type: 'text', text: `[[${doc.textBetween(from, to, ' ')}` });
  }
  start.run();
}

export const NoteLinkBridge = new BridgeExtension<NoteLinkEditorState, NoteLinkEditorInstance, NoteLinkMessage>({
  forceName: 'noteLink',
  onBridgeMessage: (editor: Editor, message) => {
    switch (message.type) {
      case 'insert-note-link':
        addLinkAtEnd(editor, linkTo(message.payload));
        return true;
      case 'link-typed-text': {
        const typed = typedLink(editor.state.selection);
        if (typed) editor.chain().focus().insertContentAt({ from: typed.from, to: typed.to }, linkTo(message.payload)).run();
        return true;
      }
      case 'start-note-link':
        startLink(editor);
        return true;
      default:
        return false;
    }
  },
  extendEditorInstance: (sendBridgeMessage) => ({
    insertNoteLink: (noteId, title) => sendBridgeMessage({ type: 'insert-note-link', payload: { noteId, title } }),
    linkTypedText: (noteId, title) => sendBridgeMessage({ type: 'link-typed-text', payload: { noteId, title } }),
    startNoteLink: () => sendBridgeMessage({ type: 'start-note-link' }),
  }),
  extendEditorState: (editor: Editor) => {
    const typed = typedLink(editor.state.selection);
    return { typedLink: typed && { ...typed, bottom: editor.view.coordsAtPos(typed.to).bottom } };
  },
});

/**
 * The bridges the note editor uses, on the phone and in its WebView bundle.
 * The bundle drops their TipTap extensions and takes the web's instead.
 */
export const noteBridges = [
  CoreBridge,
  HistoryBridge,
  BoldBridge,
  ItalicBridge,
  StrikeBridge,
  UnderlineBridge,
  HeadingBridge,
  BulletListBridge,
  OrderedListBridge,
  ListItemBridge,
  LinkBridge,
  HardBreakBridge,
  CodeBlockBridge,
  MarkdownBridge,
  DictationBridge,
  NoteLinkBridge,
];

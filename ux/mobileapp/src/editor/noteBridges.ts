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

type NoteLinkMessage = { type: 'insert-note-link'; payload: { noteId: string; title: string } };

export type NoteLinkEditorInstance = { insertNoteLink: (noteId: string, title: string) => void };

/** Adds a link to another note at the end of the note, in the form the web's NoteLink reads. */
export const NoteLinkBridge = new BridgeExtension<object, NoteLinkEditorInstance, NoteLinkMessage>({
  forceName: 'noteLink',
  onBridgeMessage: (editor: Editor, message) => {
    if (message.type !== 'insert-note-link') return false;
    const { noteId, title } = message.payload;
    const { doc } = editor.state;
    const last = doc.lastChild;
    const link = [
      { type: 'text', text: '[[', marks: [{ type: 'noteLinkBracket', attrs: { side: 'open' } }] },
      { type: 'text', text: title, marks: [{ type: 'noteLink', attrs: { noteId } }] },
      { type: 'text', text: ']]', marks: [{ type: 'noteLinkBracket', attrs: { side: 'close' } }] },
    ];
    if (last?.type.name === 'paragraph') {
      const spaced = last.textContent && !/\s$/.test(last.textContent) ? [{ type: 'text', text: ' ' }, ...link] : link;
      editor.commands.insertContentAt(doc.content.size - 1, spaced);
    } else {
      editor.commands.insertContentAt(doc.content.size, { type: 'paragraph', content: link });
    }
    return true;
  },
  extendEditorInstance: (sendBridgeMessage) => ({
    insertNoteLink: (noteId: string, title: string) =>
      sendBridgeMessage({ type: 'insert-note-link', payload: { noteId, title } }),
  }),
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

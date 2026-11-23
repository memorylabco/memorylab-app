import type { Editor } from '@tiptap/core';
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
  MarkdownBridge,
  DictationBridge,
];

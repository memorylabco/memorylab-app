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
];

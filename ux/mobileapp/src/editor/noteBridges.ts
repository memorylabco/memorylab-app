import { typedLink, type LinkQuery } from '@memorylab/core';
import type { Around, Placement, Shape } from '@memorylab/core/rewrite';
import type { Editor } from '@tiptap/core';
import type {} from '@tiptap/extension-code-block';
import type {} from '@tiptap/markdown';
import type { Node } from '@tiptap/pm/model';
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
  /** Types `[[` before the selected text, or after text that can't be searched for, changing none of it. */
  startNoteLink: () => void;
};

export type NoteLinkEditorState = { typedLink: LinkQuery | null };

// A ] would end the link's text early when the note is next read.
const linkName = (title: string) => (title.includes(']') ? title.replace(/\[/g, '(').replace(/\]/g, ')') : title);

/** A link in the form the web's NoteLink reads. */
const linkTo = ({ noteId, title }: { noteId: string; title: string }) => [
  { type: 'text', text: '[[', marks: [{ type: 'noteLinkBracket', attrs: { side: 'open' } }] },
  { type: 'text', text: linkName(title), marks: [{ type: 'noteLink', attrs: { noteId } }] },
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

const linkMarks = new Set(['link', 'noteLink', 'noteLinkBracket']);
const inLink = (node: Node | null) => !!node?.marks.some(({ type }) => linkMarks.has(type.name));
const opensLink = (node: Node | null) => !!node?.marks.some(({ type, attrs }) => type.name === 'noteLinkBracket' && attrs.side === 'open');

/** The position, or the end of the link it is inside. */
function outsideLink(doc: Node, pos: number): number {
  let $pos = doc.resolve(pos);
  // Between two links side by side, the one after opens and the one before doesn't.
  const inside = () => inLink($pos.nodeBefore) && inLink($pos.nodeAfter) && (opensLink($pos.nodeBefore) || !opensLink($pos.nodeAfter));
  while (inside()) $pos = doc.resolve($pos.pos + $pos.nodeAfter!.nodeSize);
  return $pos.pos;
}

/** Types `[[` at a position, with the cursor then at `caret`, or changes nothing where that would start no link. */
const typeBrackets = (editor: Editor, at: number, caret: number) =>
  editor
    .chain()
    .command(({ tr, state }) => !!tr.insert(at, state.schema.text('[[')))
    .setTextSelection(caret + 2)
    .command(({ tr }) => {
      const starts = typedLink(tr.selection)?.from === at;
      if (!starts) tr.setMeta('preventDispatch', true);
      return starts;
    })
    .run();

function startLink(editor: Editor) {
  editor.commands.focus();
  const { doc, selection } = editor.state;
  const { from, to, $from, $to } = selection;
  if (!$from.parent.isTextblock || !$to.parent.isTextblock || typedLink(selection)) return;
  // Selected text the picker can't search for, such as a link, stays as it is, and the new link goes after it.
  const end = outsideLink(doc, to);
  if (from === to || !typeBrackets(editor, from, to)) typeBrackets(editor, end, end);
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
  extendEditorState: (editor: Editor) => ({ typedLink: typedLink(editor.state.selection) }),
});

type Rewrite = { answer: string; placement: Placement; shape: Shape };

export type RewriteMessage =
  | { type: 'ask-about-selection'; payload: { messageId: string } }
  | { type: 'selected-text'; payload: { messageId: string } }
  | { type: 'rewrite-leaves-out'; payload: Omit<Rewrite, 'placement'> & { messageId: string } }
  | { type: 'use-rewrite'; payload: Rewrite & { messageId: string } }
  | { type: 'undo-rewrite'; payload?: undefined };

/** Text to rewrite, and the text around it where it is part of a sentence. */
export type AskedAbout = { text: string; around: Around | null };

export type RewriteEditorInstance = {
  /** The selected text, which the rewrite then replaces or goes below, or null where none is selected. */
  askAboutSelection: () => Promise<AskedAbout | null>;
  /** The words selected, and no more of a link or a table they are part of. What a rewrite replaces stays as it was. */
  selectedText: () => Promise<string>;
  /** What a rewrite of the text asked about would leave out, as a sentence, or nothing. */
  rewriteLeavesOut: (answer: string, shape: Shape) => Promise<string>;
  /** Puts the rewrite in the note, or answers false where the text asked about has changed since. */
  useRewrite: (answer: string, placement: Placement, shape: Shape) => Promise<boolean>;
  /** Takes the rewrite back, while the note is as the rewrite left it. */
  undoRewrite: () => void;
};

/** Whether text is selected that the AI can be asked about, and whether `undoRewrite` would take a rewrite back. */
export type RewriteEditorState = { askable: boolean; rewriteUndoable: boolean };

// The page answers these from `editor-web/rewriteOnPage.ts`, which needs ProseMirror, and the app carries none.
export const RewriteBridge = new BridgeExtension<object, RewriteEditorInstance, RewriteMessage>({
  forceName: 'rewrite',
  extendEditorInstance: (sendBridgeMessage, _webView, _state, _setState, _platform, context) => ({
    askAboutSelection: () => context!.rpc<AskedAbout | null>({ type: 'ask-about-selection' }),
    selectedText: () => context!.rpc<string>({ type: 'selected-text' }),
    rewriteLeavesOut: (answer, shape) => context!.rpc<string>({ type: 'rewrite-leaves-out', payload: { answer, shape } }),
    useRewrite: (answer, placement, shape) => context!.rpc<boolean>({ type: 'use-rewrite', payload: { answer, placement, shape } }),
    undoRewrite: () => sendBridgeMessage({ type: 'undo-rewrite' }),
  }),
});

/** Where the line with the cursor is, from the top of the text, or null while text is selected. */
export type CaretEditorState = { caret: { top: number; bottom: number } | null };

export const CaretBridge = new BridgeExtension<CaretEditorState, object, { type: never }>({
  forceName: 'caret',
  extendEditorState: ({ state: { selection }, view }: Editor) => {
    if (!selection.empty) return { caret: null };
    const text = view.dom.getBoundingClientRect();
    const { top, bottom } = view.coordsAtPos(selection.head);
    return { caret: { top: top - text.top, bottom: bottom - text.top } };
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
  RewriteBridge,
  CaretBridge,
];

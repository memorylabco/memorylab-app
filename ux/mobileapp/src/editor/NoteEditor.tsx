import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { RichText, useEditorBridge, type BridgeState, type EditorBridge } from '@10play/tentap-editor';
import { Platform, useWindowDimensions } from 'react-native';
import { largestScale } from '@/components/Text';
import { useColors, type Colors } from '@/theme';
import { editorHtml } from './editorHtml';
import {
  noteBridges,
  openNoteLink,
  type CaretEditorState,
  type CodeBlockEditorInstance,
  type CodeBlockEditorState,
  type DictationEditorInstance,
  type MarkdownEditorInstance,
  type NoteLinkEditorInstance,
  type NoteLinkEditorState,
  type RewriteEditorInstance,
  type RewriteEditorState,
  type TappedNoteLink,
} from './noteBridges';
import { textCss } from './textCss';

type HandleInstances = MarkdownEditorInstance & DictationEditorInstance & NoteLinkEditorInstance & RewriteEditorInstance;

type NoteEditorBridge = EditorBridge & HandleInstances & CodeBlockEditorInstance;

type NoteEditorState = BridgeState & CodeBlockEditorState & NoteLinkEditorState & RewriteEditorState & CaretEditorState;

export type NoteFormat = 'bold' | 'italic' | 'heading' | 'bulletList' | 'orderedList' | 'codeBlock';

const formats: Record<NoteFormat, { isOn(state: NoteEditorState): boolean; toggle(editor: NoteEditorBridge): void }> = {
  bold: { isOn: (state) => state.isBoldActive, toggle: (editor) => editor.toggleBold() },
  italic: { isOn: (state) => state.isItalicActive, toggle: (editor) => editor.toggleItalic() },
  // The level the web's Heading button gives.
  heading: { isOn: (state) => state.headingLevel !== undefined, toggle: (editor) => editor.toggleHeading(2) },
  bulletList: { isOn: (state) => state.isBulletListActive, toggle: (editor) => editor.toggleBulletList() },
  orderedList: { isOn: (state) => state.isOrderedListActive, toggle: (editor) => editor.toggleOrderedList() },
  codeBlock: { isOn: (state) => state.isCodeBlockActive, toggle: (editor) => editor.toggleCodeBlock() },
};

export type NoteEditorHandle = HandleInstances & {
  toggle: (format: NoteFormat) => void;
  /** Puts the caret at the start of the text, or its end, and opens the keyboard. */
  focus: (at?: 'start' | 'end') => void;
  blur: () => void;
};

/** A `[[` being typed: where it starts, the text typed after it, and whether the editor has the focus. */
export type TypedLink = { from: number; query: string; focused: boolean };

/** How far down the editor the line with the cursor starts and ends. */
export type Caret = NonNullable<CaretEditorState['caret']>;

type Props = {
  /** The note's content, in the markdown the web's editor writes. */
  markdown: string;
  onChange?: (markdown: string) => void;
  /** The page has been written in; `onChange` follows once it has given its markdown. */
  onEdit?: () => void;
  /** Called when a link to a note is tapped. Without it, links look like the text around them. */
  onOpenLink?: (link: TappedNoteLink) => void;
  /** Called with the formatting the cursor is in, whenever that changes. */
  onFormats?: (formats: NoteFormat[]) => void;
  /** Called with the `[[` the cursor is in, or null in none, whenever that changes. */
  onTypedLink?: (typed: TypedLink | null) => void;
  /** Called with the line the cursor is on, or null without the focus or a cursor, whenever that changes. */
  onCaret?: (caret: Caret | null) => void;
  /** Called with whether the AI can be asked about the selection, and a rewrite taken back, whenever either changes. */
  onRewriteState?: (state: RewriteEditorState) => void;
  ref?: Ref<NoteEditorHandle>;
};

/** How tall the text of a short note is, so there is room to tap in. */
export const shortestText = 240;

const themeCss = (colors: Colors, linksOpen: boolean) => `
  body { color: ${colors.ink}; background-color: ${colors.background}; }
  a { color: ${colors.link}; }
  ${linksOpen ? `.note-link[data-note-id] { color: ${colors.link}; font-weight: 700; }` : ''}
  .note-link-bracket { color: ${colors.secondary}; }
  .highlight-background { background-color: ${colors.accentTint}; }
  .ProseMirror blockquote { padding-left: 14px; border-left: 3px solid ${colors.border}; }
  .ProseMirror pre { margin: 0 0 12px; padding: 10px 12px; border-radius: 10px; background-color: ${colors.chip}; font-family: Courier, monospace; white-space: pre-wrap; }
  #root div.dynamic-height .ProseMirror { min-height: ${shortestText}px; }
  .ProseMirror hr { border: 0; border-top: 1px solid ${colors.border}; }
`;

export function NoteEditor({ markdown, onCaret, onChange, onEdit, onFormats, onOpenLink, onRewriteState, onTypedLink, ref }: Props) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onEditRef = useRef(onEdit);
  onEditRef.current = onEdit;
  const colors = useColors();
  const linksOpen = onOpenLink !== undefined;

  const editor = useEditorBridge({
    customSource: editorHtml,
    bridgeExtensions: noteBridges,
    initialContent: markdown,
    // Otherwise RichText's style replaces the WebView's own layout instead of adding to it.
    mergeStyles: true,
    dynamicHeight: true,
    onChange: async () => {
      onEditRef.current?.();
      onChangeRef.current?.(await (editor as NoteEditorBridge).getMarkdown());
    },
  }) as NoteEditorBridge;

  useEffect(() => {
    editor.injectCSS(themeCss(colors, linksOpen), 'note-theme');
  }, [editor, colors, linksOpen]);

  const { fontScale } = useWindowDimensions();
  // Android's web views grow their text themselves.
  const textScale = Platform.OS === 'ios' ? fontScale : 1;
  useEffect(() => {
    editor.injectCSS(textCss((size) => size * Math.min(textScale, largestScale({ fontSize: size })!)), 'note-text-size');
  }, [editor, textScale]);

  const onFormatsRef = useRef(onFormats);
  onFormatsRef.current = onFormats;
  useEffect(() => {
    let told = '';
    return editor._subscribeToEditorStateUpdate((state) => {
      const on = (Object.keys(formats) as NoteFormat[]).filter((format) => formats[format].isOn(state as NoteEditorState));
      if (on.join() === told) return;
      told = on.join();
      onFormatsRef.current?.(on);
    });
  }, [editor]);

  const onCaretRef = useRef(onCaret);
  onCaretRef.current = onCaret;
  useEffect(() => {
    let told = 'null';
    return editor._subscribeToEditorStateUpdate((state) => {
      const { isFocused, caret } = state as NoteEditorState;
      const at = isFocused ? caret : null;
      if (JSON.stringify(at) === told) return;
      told = JSON.stringify(at);
      onCaretRef.current?.(at);
    });
  }, [editor]);

  const onTypedLinkRef = useRef(onTypedLink);
  onTypedLinkRef.current = onTypedLink;
  useEffect(() => {
    let told = 'null';
    return editor._subscribeToEditorStateUpdate((state) => {
      const { isFocused, typedLink } = state as NoteEditorState;
      const typed = typedLink ? { from: typedLink.from, query: typedLink.query, focused: isFocused } : null;
      if (JSON.stringify(typed) === told) return;
      told = JSON.stringify(typed);
      onTypedLinkRef.current?.(typed);
    });
  }, [editor]);

  const onRewriteStateRef = useRef(onRewriteState);
  onRewriteStateRef.current = onRewriteState;
  useEffect(() => {
    let told: RewriteEditorState = { askable: false, rewriteUndoable: false };
    return editor._subscribeToEditorStateUpdate((state) => {
      const { askable, rewriteUndoable } = state as NoteEditorState;
      if (askable === told.askable && rewriteUndoable === told.rewriteUndoable) return;
      told = { askable, rewriteUndoable };
      onRewriteStateRef.current?.(told);
    });
  }, [editor]);

  useImperativeHandle(
    ref,
    () => ({
      getMarkdown: () => editor.getMarkdown(),
      insertDictation: (text) => editor.insertDictation(text),
      insertNoteLink: (noteId, title) => editor.insertNoteLink(noteId, title),
      linkTypedText: (noteId, title) => editor.linkTypedText(noteId, title),
      startNoteLink: () => {
        // Android opens the keyboard only for a focus asked for here.
        editor.focus(null);
        editor.startNoteLink();
      },
      askAboutSelection: () => editor.askAboutSelection(),
      selectedText: () => editor.selectedText(),
      rewriteLeavesOut: (answer, shape) => editor.rewriteLeavesOut(answer, shape),
      useRewrite: (answer, placement, shape) => editor.useRewrite(answer, placement, shape),
      undoRewrite: () => editor.undoRewrite(),
      toggle: (format) => formats[format].toggle(editor),
      focus: (at = 'start') => editor.focus(at),
      blur: () => editor.blur(),
    }),
    [editor],
  );

  const readMessage = (event: { nativeEvent: { data: string } }) => {
    const { type, payload } = JSON.parse(event.nativeEvent.data);
    if (type === openNoteLink) onOpenLink?.(payload);
  };

  return (
    <RichText
      editor={editor}
      style={{ backgroundColor: colors.background }}
      onMessage={readMessage}
      // Otherwise the bridges get no messages.
      exclusivelyUseCustomOnMessage={false}
    />
  );
}

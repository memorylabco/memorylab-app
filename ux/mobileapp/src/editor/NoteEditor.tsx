import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { RichText, useEditorBridge, type BridgeState, type EditorBridge } from '@10play/tentap-editor';
import { Platform, useWindowDimensions } from 'react-native';
import { largestScale } from '@/components/Text';
import { useColors, type Colors } from '@/theme';
import { editorHtml } from './editorHtml';
import {
  noteBridges,
  openNoteLink,
  type CodeBlockEditorInstance,
  type CodeBlockEditorState,
  type DictationEditorInstance,
  type MarkdownEditorInstance,
  type NoteLinkEditorInstance,
  type TappedNoteLink,
} from './noteBridges';
import { textCss } from './textCss';

type HandleInstances = MarkdownEditorInstance & DictationEditorInstance & NoteLinkEditorInstance;

type NoteEditorBridge = EditorBridge & HandleInstances & CodeBlockEditorInstance;

type NoteEditorState = BridgeState & CodeBlockEditorState;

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
  /** Puts the caret at the start of the text, and opens the keyboard. */
  focus: () => void;
  blur: () => void;
};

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
  ref?: Ref<NoteEditorHandle>;
};

const themeCss = (colors: Colors, linksOpen: boolean) => `
  body { color: ${colors.ink}; background-color: ${colors.background}; }
  a { color: ${colors.link}; }
  ${linksOpen ? `.note-link[data-note-id] { color: ${colors.link}; font-weight: 700; }` : ''}
  .note-link-bracket { color: ${colors.secondary}; }
  .highlight-background { background-color: ${colors.accentTint}; }
  .ProseMirror blockquote { padding-left: 14px; border-left: 3px solid ${colors.border}; }
  .ProseMirror pre { margin: 0 0 12px; padding: 10px 12px; border-radius: 10px; background-color: ${colors.chip}; font-family: Courier, monospace; white-space: pre-wrap; }
  .ProseMirror hr { border: 0; border-top: 1px solid ${colors.border}; }
`;

export function NoteEditor({ markdown, onChange, onEdit, onFormats, onOpenLink, ref }: Props) {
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

  useImperativeHandle(
    ref,
    () => ({
      getMarkdown: () => editor.getMarkdown(),
      insertDictation: (text) => editor.insertDictation(text),
      insertNoteLink: (noteId, title) => editor.insertNoteLink(noteId, title),
      toggle: (format) => formats[format].toggle(editor),
      focus: () => editor.focus('start'),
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

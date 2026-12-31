import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { RichText, useEditorBridge, type EditorBridge } from '@10play/tentap-editor';
import { useColors, type Colors } from '@/theme';
import { editorHtml } from './editorHtml';
import {
  noteBridges,
  type DictationEditorInstance,
  type MarkdownEditorInstance,
  type NoteLinkEditorInstance,
} from './noteBridges';

type BridgeInstances = MarkdownEditorInstance & DictationEditorInstance & NoteLinkEditorInstance;

export type NoteEditorHandle = BridgeInstances & {
    toggleBold: () => void;
    toggleBulletList: () => void;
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
  ref?: Ref<NoteEditorHandle>;
};

type NoteEditorBridge = EditorBridge & BridgeInstances;

const themeCss = (colors: Colors) => `
  body { color: ${colors.ink}; background-color: ${colors.background}; }
  a { color: ${colors.link}; }
  .highlight-background { background-color: ${colors.accentTint}; }
  .ProseMirror blockquote { padding-left: 14px; border-left: 3px solid ${colors.border}; }
  .ProseMirror hr { border: 0; border-top: 1px solid ${colors.border}; }
`;

export function NoteEditor({ markdown, onChange, onEdit, ref }: Props) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onEditRef = useRef(onEdit);
  onEditRef.current = onEdit;
  const colors = useColors();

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
    editor.injectCSS(themeCss(colors), 'note-theme');
  }, [editor, colors]);

  useImperativeHandle(
    ref,
    () => ({
      getMarkdown: () => editor.getMarkdown(),
      insertDictation: (text) => editor.insertDictation(text),
      insertNoteLink: (noteId, title) => editor.insertNoteLink(noteId, title),
      toggleBold: () => editor.toggleBold(),
      toggleBulletList: () => editor.toggleBulletList(),
      focus: () => editor.focus('start'),
      blur: () => editor.blur(),
    }),
    [editor],
  );

  return <RichText editor={editor} style={{ backgroundColor: colors.background }} />;
}

import { useImperativeHandle, useRef, type Ref } from 'react';
import { RichText, useEditorBridge, type EditorBridge } from '@10play/tentap-editor';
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
  };

type Props = {
  /** The note's content, in the markdown the web's editor writes. */
  markdown: string;
  onChange?: (markdown: string) => void;
  ref?: Ref<NoteEditorHandle>;
};

type NoteEditorBridge = EditorBridge & BridgeInstances;

export function NoteEditor({ markdown, onChange, ref }: Props) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const editor = useEditorBridge({
    customSource: editorHtml,
    bridgeExtensions: noteBridges,
    initialContent: markdown,
    onChange: async () => onChangeRef.current?.(await (editor as NoteEditorBridge).getMarkdown()),
  }) as NoteEditorBridge;

  useImperativeHandle(
    ref,
    () => ({
      getMarkdown: () => editor.getMarkdown(),
      insertDictation: (text) => editor.insertDictation(text),
      insertNoteLink: (noteId, title) => editor.insertNoteLink(noteId, title),
      toggleBold: () => editor.toggleBold(),
      toggleBulletList: () => editor.toggleBulletList(),
    }),
    [editor],
  );

  return <RichText editor={editor} />;
}

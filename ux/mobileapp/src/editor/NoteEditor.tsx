import { useImperativeHandle, useRef, type Ref } from 'react';
import { RichText, useEditorBridge, type EditorBridge } from '@10play/tentap-editor';
import { editorHtml } from './editorHtml';
import { noteBridges, type MarkdownEditorInstance } from './noteBridges';

export type NoteEditorHandle = MarkdownEditorInstance;

type Props = {
  /** The note's content, in the markdown the web's editor writes. */
  markdown: string;
  onChange?: (markdown: string) => void;
  ref?: Ref<NoteEditorHandle>;
};

export function NoteEditor({ markdown, onChange, ref }: Props) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const editor = useEditorBridge({
    customSource: editorHtml,
    bridgeExtensions: noteBridges,
    initialContent: markdown,
    onChange: async () => onChangeRef.current?.(await markdownOf(editor)),
  });

  useImperativeHandle(ref, () => ({ getMarkdown: () => markdownOf(editor) }), [editor]);

  return <RichText editor={editor} />;
}

const markdownOf = (editor: EditorBridge) => (editor as EditorBridge & MarkdownEditorInstance).getMarkdown();

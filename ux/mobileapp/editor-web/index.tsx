import { createRoot } from 'react-dom/client';
import { BridgeExtension, EditorContent, useTenTap } from '@10play/tentap-editor';
import { boot } from '@10play/tentap-editor/src/web/runtime';
import { noteContentExtensions, toNoteEditorContent } from '../../shared/components/deck/extensions/noteContent';
import { noteBridges } from '../src/editor/noteBridges';

const withoutExtension = (bridge: BridgeExtension) =>
  new BridgeExtension({ ...bridge, forceName: bridge.name, tiptapExtension: undefined, tiptapExtensionDeps: undefined });

const bridges = noteBridges.map(withoutExtension);

function NoteEditor() {
  const { initialContent, dynamicHeight } = boot().requireConfig();
  const editor = useTenTap({
    bridges,
    tiptapOptions: {
      extensions: noteContentExtensions(),
      content: toNoteEditorContent(typeof initialContent === 'string' ? initialContent : ''),
      contentType: 'markdown',
    },
  });
  return <EditorContent editor={editor} className={dynamicHeight ? 'tentap-root dynamic-height' : 'tentap-root'} />;
}

const runtime = boot();
runtime.whenConfigured(() => {
  try {
    createRoot(document.getElementById('root')!).render(<NoteEditor />);
  } catch (error) {
    runtime.reportBootError(error);
    throw error;
  }
});

import { createRoot } from 'react-dom/client';
import { BridgeExtension, EditorContent, useTenTap } from '@10play/tentap-editor';
import { boot } from '@10play/tentap-editor/src/web/runtime';
import { noteContentExtensions, toNoteEditorContent } from './extensions/noteContent';
import { OpenNoteLink } from './extensions/OpenNoteLink';
import { noteBridges, openNoteLink } from '../src/editor/noteBridges';
import { rewriteOnPage } from './rewriteOnPage';
import { textCss } from '../src/editor/textCss';

const withoutExtension = (bridge: BridgeExtension) =>
  new BridgeExtension({ ...bridge, forceName: bridge.name, tiptapExtension: undefined, tiptapExtensionDeps: undefined });

const bridges = [...noteBridges.map(withoutExtension), rewriteOnPage];

const openTappedLinks = OpenNoteLink.configure({ onOpen: (payload) => boot().post({ type: openNoteLink, payload }) });

function NoteEditor() {
  const { initialContent, dynamicHeight } = boot().requireConfig();
  const editor = useTenTap({
    bridges,
    tiptapOptions: {
      extensions: noteContentExtensions({ editing: [openTappedLinks] }),
      content: toNoteEditorContent(typeof initialContent === 'string' ? initialContent : ''),
      contentType: 'markdown',
    },
  });
  return <EditorContent editor={editor} className={dynamicHeight ? 'tentap-root dynamic-height' : 'tentap-root'} />;
}

// The app's own sizes reach the page only once it is ready.
const style = document.createElement('style');
style.textContent = textCss((size) => size);
document.head.append(style);

const runtime = boot();
runtime.whenConfigured(() => {
  try {
    createRoot(document.getElementById('root')!).render(<NoteEditor />);
  } catch (error) {
    runtime.reportBootError(error);
    throw error;
  }
});

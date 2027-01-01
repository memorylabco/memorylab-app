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

// The page is as tall as its text, so it scrolls only until the app has made room for a new line, and would stay scrolled.
const keepAtTop = ({ target }: Event) => {
  const scrolled = target === document ? document.scrollingElement : (target as Element);
  if (scrolled && scrolled.scrollTop !== 0 && (target === document || scrolled.matches('.dynamic-height'))) scrolled.scrollTop = 0;
};
document.addEventListener('scroll', keepAtTop, true);

const runtime = boot();
runtime.whenConfigured(() => {
  try {
    createRoot(document.getElementById('root')!).render(<NoteEditor />);
  } catch (error) {
    runtime.reportBootError(error);
    throw error;
  }
});

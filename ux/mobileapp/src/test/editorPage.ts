import { act, waitFor } from 'expo-router/testing-library';

const { openPages }: typeof import('../../__mocks__/react-native-webview') = require('react-native-webview');

// The app's colours reach the page once the editor has said it is ready, before which it reports no typing.
const themed = ({ document }: { document: Document }) => [...document.querySelectorAll('style')].some((style) => style.textContent?.includes('.ProseMirror hr'));

export function editorPage() {
  return waitFor(
    () => {
      const [page] = openPages;
      if (!page?.document.querySelector('.ProseMirror') || !themed(page)) throw new Error('The editor has not loaded');
      return page;
    },
    { timeout: 5000 },
  );
}

export const editorText = () => [...openPages][0].document.querySelector('.ProseMirror')!.textContent;

// Types into the editor's page as a keyboard would, through the DOM ProseMirror watches.
export async function typeInEditor(text: string) {
  const [page] = openPages;
  const { document } = page;
  await act(async () => {
    const typed = document.createTextNode(text);
    const paragraph = document.querySelector('.ProseMirror p:last-of-type');
    if (paragraph) {
      paragraph.replaceChildren(typed);
    } else {
      const added = document.createElement('p');
      added.append(typed);
      document.querySelector('.ProseMirror')!.append(added);
    }
    const caret = document.createRange();
    caret.setStart(typed, text.length);
    page.getSelection()!.removeAllRanges();
    page.getSelection()!.addRange(caret);
  });
}

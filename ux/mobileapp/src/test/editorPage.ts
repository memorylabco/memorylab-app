import type { Editor } from '@tiptap/core';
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

/**
 * Selects the first `text` in the note opened first. With a number, puts the cursor that far into it, and with more text,
 * selects on to the end of that.
 */
export function selectInEditor(text: string, to?: number | string) {
  const { editor } = [...openPages][0].document.querySelector('.ProseMirror') as unknown as { editor: Editor };
  const find = (words: string) => {
    let from = -1;
    editor.state.doc.descendants((node, pos) => {
      const found = node.isText ? node.text!.indexOf(words) : -1;
      if (from < 0 && found >= 0) from = pos + found;
    });
    if (from < 0) throw new Error(`The note doesn’t say ${words}`);
    return from;
  };
  const from = find(text);
  const range = typeof to === 'number' ? from + to : { from, to: to === undefined ? from + text.length : find(to) + to.length };
  return act(async () => void editor.commands.setTextSelection(range));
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

const shownEditor = () => ([...openPages][0].document.querySelector('.ProseMirror') as unknown as { editor: Editor }).editor;

/** Puts the cursor in the note opened first, at its end or straight after the first `text`, with the keyboard up. */
export async function tapEditor(text?: string) {
  if (text !== undefined) await selectInEditor(text, text.length);
  await act(async () => void shownEditor().commands.focus(text === undefined ? 'end' : null));
}

/** Types at the cursor, or over what is selected, as the phone's keyboard does. */
export function typeAtCursor(text: string) {
  return act(async () => {
    for (const character of text) {
      const { view } = shownEditor();
      const { from, to } = view.state.selection;
      const insert = () => view.state.tr.insertText(character, from, to);
      if (!view.someProp('handleTextInput', (handle) => handle(view, from, to, character, insert))) view.dispatch(insert());
    }
  });
}

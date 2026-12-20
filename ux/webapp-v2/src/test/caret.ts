import { act } from '@testing-library/react';

// jsdom lays out no text, so the caret is put where a click would leave it. jsdom tells the editor in a task of its own,
// which ProseMirror's focus timer can come before and undo.
export function putCaretAtEnd(element: Element) {
  act(() => {
    const selection = document.getSelection()!;
    selection.selectAllChildren(element);
    selection.collapseToEnd();
    document.dispatchEvent(new Event('selectionchange'));
  });
}

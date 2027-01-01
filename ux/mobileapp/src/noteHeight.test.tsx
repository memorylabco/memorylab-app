import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';

import { createNote, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { ScrollView, StyleSheet } from 'react-native';
import { openAppDatabase } from './storage/appDatabase';
import { editorPage, tapEditor, typeAtCursor } from './test/editorPage';
import { user } from './test/fakes';
import { signedIn } from './test/signedIn';

const { layout }: typeof import('../__mocks__/react-native-webview') = require('react-native-webview');

const line = 38;
const lines = (count: number) => Array.from({ length: count }, (_, at) => `Line ${at + 1}.`).join('\n\n');

let db: Database;

beforeEach(async () => {
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createNote(db, user.id, 'long', { title: 'Long', content: lines(20), tags: [], topicId: null });
  layout.blockHeight = line;
});

afterEach(() => {
  layout.blockHeight = 0;
  jest.restoreAllMocks();
});

const openNote = () => renderRouter('./src/app', { initialUrl: '/note/long' });

async function openWhileRevising() {
  updateDocument(db, user.id, 'long', { reviewData: { nextReviewDate: '2020-01-01T00:00:00.000Z' } });
  await renderRouter('./src/app', { initialUrl: '/revision?note=long&card=recall' });
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit note' }));
}

const textHeight = () => StyleSheet.flatten(screen.getByTestId('webview-container').props.style).height;

test.each([
  ['Edit note', openNote],
  ['a note edited while revising', openWhileRevising],
])('the text of %s is as tall as its words, and grows as more are written', async (_, open) => {
  await open();
  await editorPage();
  await waitFor(() => expect(textHeight()).toBe(20 * line));

  await tapEditor();
  const page = await editorPage();
  await act(async () => {
    page.document.querySelector('.ProseMirror')!.dispatchEvent(new page.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });

  await waitFor(() => expect(textHeight()).toBe(21 * line));
});

test('the text of a short note keeps room to tap in', async () => {
  await renderRouter('./src/app', { initialUrl: '/capture' });
  const page = await editorPage();

  expect(page.getComputedStyle(page.document.querySelector('.ProseMirror')!).minHeight).toBe('240px');
});

test('the text never stays scrolled within itself, as it does for a moment when a new line is taller than it', async () => {
  await openNote();
  const page = await editorPage();
  const text = page.document.querySelector('.tentap-root')!;

  text.scrollTop = line;
  text.dispatchEvent(new page.Event('scroll'));

  expect(text.scrollTop).toBe(0);
});

const editorTop = 300;

/** The form as it shows with the keyboard up, which a scroll moves, as far as its content goes. */
async function keyboardUp(height = 330, content = Infinity) {
  const shown = { from: 0, height, content };
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation((to) => {
    shown.from = Math.min((to as { y: number }).y, Math.max(0, shown.content - shown.height));
  });
  const at = (y: number, height: number) => ({ nativeEvent: { layout: { x: 0, y, width: 390, height } } });
  await fireEvent(screen.getByTestId('note-text'), 'layout', at(editorTop, 20 * line));
  await fireEvent(screen.getByTestId('note-form'), 'layout', at(0, height));
  const grow = (to: number) => {
    shown.content = to;
    return fireEvent(screen.getByTestId('note-form'), 'contentSizeChange', 390, to);
  };
  if (content !== Infinity) await grow(content);
  return {
    grow,
    triedToShow: (top: number) => scrollTo.mock.calls.some(([to]) => editorTop + top + line <= (to as { y: number }).y + shown.height),
    shows: (top: number) => shown.from <= editorTop + top && editorTop + top + line <= shown.from + shown.height,
    resize: (next: number) => {
      shown.height = next;
      return fireEvent(screen.getByTestId('note-form'), 'layout', at(0, next));
    },
  };
}

/** Puts the cursor's line that far down the page, as the browser lays it out. */
async function caretAt(top: number) {
  const page = await editorPage();
  page.Range.prototype.getClientRects = () => [new page.DOMRect(0, top, 1, line)] as unknown as DOMRectList;
}

describe.each([
  ['New note', () => renderRouter('./src/app', { initialUrl: '/capture' })],
  ['Edit note', openNote],
  ['a note edited while revising', openWhileRevising],
])('in %s', (_, open) => {
  test('the line being typed stays in sight, wherever the cursor goes', async () => {
    await open();
    await editorPage();
    await caretAt(0);
    await tapEditor();
    const form = await keyboardUp();

    await caretAt(19 * line);
    await typeAtCursor('a');
    await waitFor(() => expect(form.shows(19 * line)).toBe(true));

    await caretAt(2 * line);
    await typeAtCursor('b');
    await waitFor(() => expect(form.shows(2 * line)).toBe(true));
  });

  test('a new line comes into sight once the form has grown to hold it, when that is after the cursor is on it', async () => {
    await open();
    await editorPage();
    const form = await keyboardUp(330, 330);

    await caretAt(line);
    await tapEditor();
    await typeAtCursor('a');
    // The form can't scroll that far yet, so it stays where it is.
    await waitFor(() => expect(form.triedToShow(line)).toBe(true));
    expect(form.shows(line)).toBe(false);
    await form.grow(editorTop + 2 * line + 20);

    await waitFor(() => expect(form.shows(line)).toBe(true));
  });

  test('the line with the cursor stays in sight as the keyboard takes more room', async () => {
    await open();
    await editorPage();
    const form = await keyboardUp(700);
    await caretAt(6 * line);
    await tapEditor();
    await typeAtCursor('a');

    await form.resize(330);

    await waitFor(() => expect(form.shows(6 * line)).toBe(true));
  });
});

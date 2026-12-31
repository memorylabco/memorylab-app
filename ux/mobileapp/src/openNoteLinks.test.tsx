import { createDocument, deleteDocument, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { editorPage } from './test/editorPage';
import { speech, user } from './test/fakes';
import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { signedIn } from './test/signedIn';

const { openPages }: typeof import('../__mocks__/react-native-webview') = require('react-native-webview');

let db: Database;

beforeEach(async () => {
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

function note(id: string, title: string, text = '', fields: Record<string, unknown> = {}) {
  createDocument(db, { id, userId: user.id, contentType: 'note', title, content: text, tags: [], ...fields });
}

// Taps what shows `text` in the page of the note opened last, as a phone's browser reports a tap.
async function tapInNote(text: string, selector: string) {
  const page = [...openPages].at(-1)!;
  const found = [...page.document.querySelectorAll(`.ProseMirror ${selector}`)].find((element) => element.textContent === text);
  if (!found) throw new Error(`No ${selector} in the note says ${text}`);
  await act(async () => {
    found.dispatchEvent(new page.MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

const tapLink = (title: string) => tapInNote(title, '.note-link');

async function openNote(id: string) {
  await renderRouter('./src/app', { initialUrl: `/note/${id}` });
  await editorPage();
}

const title = () => screen.getByLabelText('Title').props.value;

test('tapping a link opens its note, and going back returns to the first with what was being written', async () => {
  note('ser', 'Ser', 'Not the same as [[estar|Estar]].');
  note('estar', 'Estar', 'For states.');
  await openNote('ser');
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Ser, half renamed');

  await tapLink('Estar');

  await waitFor(() => expect(screen).toHavePathname('/note/estar'));
  expect(title()).toBe('Estar');
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen).toHavePathname('/note/ser');
  expect(title()).toBe('Ser, half renamed');
  expect(getDocument(db, user.id, 'ser')?.title).toBe('Ser');
});

test.each([
  ['an archived note', () => note('estar', 'Estar', '', { isArchived: true }), '“Estar” is archived.'],
  [
    'a deleted note',
    () => {
      note('estar', 'Estar');
      deleteDocument(db, user.id, 'estar');
    },
    '“Estar” was deleted, or isn’t on this phone yet.',
  ],
  ['a note that never reached the phone', () => {}, '“Estar” was deleted, or isn’t on this phone yet.'],
])('tapping a link to %s says so and stays on the note, until dismissed', async (_, seed, said) => {
  note('ser', 'Ser', 'Not the same as [[estar|Estar]].');
  seed();
  await openNote('ser');

  await tapLink('Estar');

  expect(await screen.findByRole('alert')).toHaveTextContent(said);
  expect(screen).toHavePathname('/note/ser');
  await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('opening a link stops dictation into the note left behind', async () => {
  note('ser', 'Ser', 'Not the same as [[estar|Estar]].');
  note('estar', 'Estar');
  await openNote('ser');
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.listening).toBe(true));

  await tapLink('Estar');

  await waitFor(() => expect(screen).toHavePathname('/note/estar'));
  await waitFor(() => expect(speech.listening).toBe(false));
});

test('opening a link cancels dictation still waiting to start', async () => {
  note('ser', 'Ser', 'Not the same as [[estar|Estar]].');
  note('estar', 'Estar');
  let allow = () => {};
  speech.permissionHeld = new Promise((resolve) => (allow = resolve));
  await openNote('ser');
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.permissionRequests).toBe(1));

  await tapLink('Estar');
  await waitFor(() => expect(screen).toHavePathname('/note/estar'));
  await act(async () => allow());

  expect(speech.startedWith).toEqual([]);
  expect(speech.listening).toBe(false);
});

test('a link to a note merged into another opens the one that was kept', async () => {
  note('ser', 'Ser', 'Not the same as [[estar|Estar]].');
  note('estar', 'Estar', 'For states.');
  note('kept', 'Estar and its uses', 'For states and places.');
  // As a note keeps its link when it was edited on another device as the two were merged.
  updateDocument(db, user.id, 'estar', { _deleted: true, mergedInto: 'kept' });
  await openNote('ser');

  await tapLink('Estar');

  await waitFor(() => expect(screen).toHavePathname('/note/kept'));
});

test('tapping beside a link, or a link with no note yet, stays on the note and says nothing', async () => {
  note('ser', 'Ser', 'Not [[estar|Estar]] nor [[Haber]].');
  note('estar', 'Estar');
  await openNote('ser');

  await tapInNote('[[', '.note-link-bracket');
  await tapInNote(']]', '.note-link-bracket');
  await tapLink('Haber');
  await act(async () => {});

  expect(screen).toHavePathname('/note/ser');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a link stands out from the text around it', async () => {
  note('ser', 'Ser', 'Not [[estar|Estar]].');
  await openNote('ser');

  const [page] = openPages;
  const colorOf = (selector: string) => page.getComputedStyle(page.document.querySelector(`.ProseMirror ${selector}`)!).color;
  expect(colorOf('.note-link')).not.toBe(colorOf('p'));
});

import { and, eq } from 'drizzle-orm';
import { Platform } from 'react-native';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { allNotes, createDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { editorPage, editorText, typeInEditor } from './test/editorPage';
import { dragContent, hideKeyboard, keyboard, showKeyboard, user } from './test/fakes';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  await signedIn();
  db = await openAppDatabase();
  db.delete(content).run();
});

type Element = ReturnType<typeof screen.getByLabelText>;

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

const hideButton = () => screen.queryByRole('button', { name: 'Hide keyboard' });

async function openCapture() {
  await renderRouter('./src/app', { initialUrl: '/capture' });
  await editorPage();
}

// As the phone does when the user taps into one of the app's text fields.
async function tapInto(field: Element) {
  await fireEvent(field, 'focus');
  await act(async () => showKeyboard('field'));
}

async function tapIntoBody() {
  const page = await editorPage();
  await act(async () => page.document.querySelector<HTMLElement>('.ProseMirror')!.focus());
}

const body = () => screen.getByTestId('webview');

function scrollViewAround(element: Element) {
  let node: Element | null = element;
  while (node && node.type !== 'RCTScrollView') node = node.parent;
  if (!node) throw new Error('The element is not in a scroll view');
  return node;
}

async function drag(element: Element) {
  await act(async () => dragContent(scrollViewAround(element)));
}

test('the note toolbar offers Hide keyboard only while the keyboard is up', async () => {
  await openCapture();
  expect(hideButton()).toBeNull();

  await tapInto(screen.getByLabelText('Title'));
  expect(hideButton()).toBeVisible();

  // As Android's back button puts it away.
  await act(async () => hideKeyboard());
  expect(hideButton()).toBeNull();
});

const writers = [
  [
    'the title',
    async () => {
      await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
      await tapInto(screen.getByLabelText('Title'));
    },
    () => expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria'),
  ],
  [
    'a new tag',
    async () => {
      await press('Add tag');
      await fireEvent.changeText(screen.getByLabelText('New tag'), 'organelles');
      await tapInto(screen.getByLabelText('New tag'));
    },
    () => expect(screen.getByLabelText('New tag')).toHaveDisplayValue('organelles'),
  ],
  [
    'the note’s body',
    async () => {
      await typeInEditor('Two membranes');
      await tapIntoBody();
    },
    () => expect(editorText()).toBe('Two membranes'),
  ],
] as const;

test.each(writers)('Hide keyboard puts the keyboard away from %s, keeping what was written and saving nothing', async (_, write, kept) => {
  await openCapture();
  await write();
  expect(keyboard.for).not.toBeNull();

  await press('Hide keyboard');

  await waitFor(() => expect(keyboard.for).toBeNull());
  expect(hideButton()).toBeNull();
  kept();
  expect(screen).toHavePathname('/capture');
  expect(allNotes(db, user.id)).toEqual([]);
});

test('Hide keyboard on an opened note leaves the note as stored', async () => {
  createDocument(db, { id: 'n-mito', userId: user.id, contentType: 'note', title: 'Mitochondria', content: 'Two membranes' });
  const stored = () =>
    db.select({ document: content.document }).from(content).where(and(eq(content.userId, user.id), eq(content.id, 'n-mito'))).get()
      ?.document;
  const before = stored();
  await renderRouter('./src/app', { initialUrl: '/note/n-mito' });
  await tapIntoBody();

  await press('Hide keyboard');

  await waitFor(() => expect(keyboard.for).toBeNull());
  expect(screen).toHavePathname('/note/n-mito');
  expect(editorText()).toBe('Two membranes');
  expect(stored()).toEqual(before);
});

const dragged = [
  ['capture’s title', openCapture, () => tapInto(screen.getByLabelText('Title')), () => screen.getByLabelText('Title')],
  ['capture’s body', openCapture, tapIntoBody, body],
  [
    'a card’s front',
    async () => {
      await openCapture();
      await press('Add flashcard');
    },
    () => tapInto(screen.getByLabelText('Front')),
    () => screen.getByLabelText('Front'),
  ],
  [
    'a new deck’s description',
    () => renderRouter('./src/app', { initialUrl: '/new-deck' }),
    () => tapInto(screen.getByLabelText('Description (optional)')),
    () => screen.getByLabelText('Description (optional)'),
  ],
] as const;

describe.each(['ios', 'android'] as const)('on %s', (os) => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', os));

  test.each(dragged)('dragging the content puts the keyboard away from %s', async (_, open, focus, field) => {
    await open();
    await focus();
    expect(keyboard.for).not.toBeNull();

    await drag(field());

    await waitFor(() => expect(keyboard.for).toBeNull());
  });
});

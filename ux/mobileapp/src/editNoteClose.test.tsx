import { createDocument, getDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { DeviceEventEmitter } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { editorPage, editorText, typeInEditor } from './test/editorPage';
import { speech, user } from './test/fakes';
import { killApp } from './test/killApp';
import { onThePhone, reachesThePhone } from './test/onThePhone';
import { act, configure, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { signedIn } from './test/signedIn';

// The tests run as iOS, which has no back button.
jest.mock('react-native/Libraries/Utilities/BackHandler', () =>
  jest.requireActual('react-native/Libraries/Utilities/BackHandler.android'),
);

// Storage, the editor's page and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });

let db: Database;

const mitochondria = {
  id: 'n-mito',
  userId: user.id,
  contentType: 'note',
  title: 'Mitochondria',
  content: 'Two membranes, folded into cristae.',
  tags: ['organelles'],
  topicId: 'd-cell',
  flashcard: { front: 'What folds into cristae?', back: 'The inner membrane', hint: '' },
  reviewData: { easeFactor: 2.3, interval: 4, repetitions: 3, nextReviewDate: '2026-01-01T09:00:00.000Z' },
} as const;

beforeEach(async () => {
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'd-cell', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  createDocument(db, { ...mitochondria, tags: [...mitochondria.tags] });
});

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const stored = () => getDocument(db, user.id, 'n-mito');
const asking = () => screen.queryByRole('header', { name: 'Discard your changes?' });

async function openNote() {
  await renderRouter('./src/app', { initialUrl: '/deck/d-cell' });
  await fireEvent.press(screen.getByRole('link', { name: 'Mitochondria' }));
  await editorPage();
  jest.useRealTimers();
}

const pressClose = () => press('Close');

// As Android sends its back button and back gesture.
const pressBack = () => act(async () => void DeviceEventEmitter.emit('hardwareBackPress'));

// As iOS does: a screen whose removal is prevented springs back and reports the attempt.
async function swipeBack() {
  const shown = screen.container.queryAll((node) => /^RNSScreen$|^RNSModalScreen$/.test(node.type)).at(-1)!;
  if (shown.props.gestureEnabled === false) return;
  await act(async () => {
    const event = { nativeEvent: { dismissCount: 1 } };
    if (shown.props.preventNativeDismiss) shown.props.onNativeDismissCancelled(event);
    else shown.props.onDismissed(event);
  });
}

const exits = [
  ['Close', pressClose],
  ['Swiping back', swipeBack],
  ['Android’s back button', pressBack],
] as const;

test.each(exits)('%s closes a note with nothing changed at once, a card opened and left as it was included', async (_, leave) => {
  await openNote();
  await press('Edit flashcard');
  if (leave === pressClose) await press('Done');
  // Back leaves the card first.
  if (leave === pressBack) await pressBack();

  await leave();

  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(asking()).toBeNull();
});

test.each(exits)('%s asks before dropping changes, Keep editing returns to them, and Discard closes without them', async (_, leave) => {
  const before = stored();
  await openNote();
  await typeInEditor('Two membranes and a matrix.');
  await reachesThePhone(db, 'Two membranes and a matrix.');

  await leave();
  await waitFor(() => expect(asking()).toBeVisible());
  expect(screen).toHavePathname('/note/n-mito');
  await press('Keep editing');
  expect(asking()).toBeNull();
  expect(editorText()).toBe('Two membranes and a matrix.');

  await leave();
  await press('Discard');

  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(stored()).toEqual(before);
});

test.each([
  ['title', () => type('Title', 'Mitochondria, the powerhouse')],
  ['deck', async () => {
    await press('Deck: Cell Biology');
    await press('Ungrouped');
  }],
  ['tags', () => press('Remove tag organelles')],
  ['cards', async () => {
    await press('Edit flashcard');
    await press('Remove card');
  }],
])('a change to its %s alone is asked about', async (_, change) => {
  await openNote();
  await change();

  await pressClose();

  expect(asking()).toBeVisible();
});

test('a card being edited is asked about, and Keep editing returns to it as written', async () => {
  await openNote();
  await press('Edit flashcard');
  await type('Back', 'The inner one');

  await swipeBack();

  expect(asking()).toBeVisible();
  await press('Keep editing');
  expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner one');
});

test('Android’s back button on a card being edited asks about the card, and Discard puts it back as it was', async () => {
  await openNote();
  await press('Edit flashcard');
  await type('Back', 'The inner one');

  await pressBack();

  expect(screen.getByRole('header', { name: 'Discard your changes to this flashcard?' })).toBeVisible();
  expect(asking()).toBeNull();
  await press('Discard');
  expect(screen).toHavePathname('/note/n-mito');
  await press('Edit flashcard');
  expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner membrane');
});

test('a note saved with changes closes without asking', async () => {
  await openNote();
  await type('Title', 'Mitochondria, the powerhouse');

  await press('Save');

  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(asking()).toBeNull();
  expect(stored()?.title).toBe('Mitochondria, the powerhouse');
});

test('a note archived with changes asks about them, and Keep editing can still save them', async () => {
  await openNote();
  await type('Title', 'Mitochondria, the powerhouse');

  await press('Archive note');

  expect(asking()).toBeVisible();
  await press('Keep editing');
  await press('Save');
  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(stored()).toMatchObject({ title: 'Mitochondria, the powerhouse', isArchived: true });
});

test('a note deleted with changes closes without asking about them, and leaves none of them on the phone', async () => {
  await openNote();
  await type('Title', 'Mitochondria, the powerhouse');

  expect(onThePhone(db)).toContain('the powerhouse');
  await press('Delete note…');
  await press('Delete note');

  await waitFor(() => expect(screen).toHavePathname('/deck/d-cell'));
  expect(asking()).toBeNull();
  expect(onThePhone(db)).not.toContain('the powerhouse');
  expect(stored()).toBeUndefined();
});

describe('during a revision session', () => {
  const openSession = (card: string) => renderRouter('./src/app', { initialUrl: `/revision?note=n-mito&card=${card}` });

  test('Android’s back button closes a card’s editor, and Edit opens it again as it was written', async () => {
    await openSession('flashcard');
    await press('Edit flashcard');
    await type('Back', 'The inner one');

    await pressBack();

    expect(asking()).toBeNull();
    expect(screen.queryByLabelText('Back')).toBeNull();
    expect(screen.getByText('Card 1 of 1')).toBeVisible();
    expect(stored()?.flashcard).toEqual(mitochondria.flashcard);
    await press('Edit flashcard');
    expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner one');
  });

  test('Android’s back button closes a note’s editor, and Edit opens it again as it was written', async () => {
    await openSession('recall');
    await press('Edit note');
    await editorPage();
    await type('Title', 'Mitochondria, the powerhouse');

    await pressBack();

    expect(asking()).toBeNull();
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(stored()?.title).toBe('Mitochondria');
    await press('Edit note');
    await editorPage();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria, the powerhouse');
  });

  test('Android’s back button, with nothing typed from the card, leaves what Edit note had waiting', async () => {
    await openNote();
    await press('Deck: Cell Biology');
    await press('Ungrouped');
    await killApp(db);

    await openSession('recall');
    await press('Edit note');
    await editorPage();
    jest.useRealTimers();
    await pressBack();
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Edit note' })).toBeNull());
    await killApp(db);

    await openNote();
    expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
  });

  test('Android’s back button stops dictation first, keeping the words heard in the editor', async () => {
    await openSession('flashcard');
    await press('Edit flashcard');
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('and why', false));

    await pressBack();

    expect(speech.listening).toBe(false);
    expect(screen.getByLabelText('Front')).toHaveDisplayValue('What folds into cristae? and why');
    await pressBack();
    expect(screen.queryByLabelText('Front')).toBeNull();
  });

  test('Android’s back button keeps words dictated into a note that its editor’s page hasn’t reported yet', async () => {
    await openSession('recall');
    await press('Edit note');
    const page = await editorPage();
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('and they burn fuel', false));
    // A busy phone hears from the page late.
    const report = page.ReactNativeWebView!.postMessage;
    const late: string[] = [];
    page.ReactNativeWebView!.postMessage = (data) => void late.push(data);

    await pressBack();
    await pressBack();
    page.ReactNativeWebView!.postMessage = report;
    await act(async () => late.forEach((data) => report(data)));

    await waitFor(() => expect(screen.queryByLabelText('Title')).toBeNull());
    expect(asking()).toBeNull();
    expect(stored()?.content).toBe(mitochondria.content);
    await press('Edit note');
    await editorPage();
    expect(editorText()).toContain('and they burn fuel');
  });

  test('Android’s back button closes a note’s editor whose page has stopped answering', async () => {
    await openSession('recall');
    await press('Edit note');
    const page = await editorPage();
    page.ReactNativeWebView!.postMessage = () => {};

    await pressBack();

    await waitFor(() => expect(screen.queryByLabelText('Title')).toBeNull());
  });

  test('Android’s back button ends the session once the editor is closed', async () => {
    await openSession('flashcard');
    await press('Edit flashcard');

    await pressBack();
    expect(screen).toHavePathname('/revision');
    await pressBack();

    expect(screen).not.toHavePathname('/revision');
  });

  test('Cancel asks before dropping changes to a note’s title and text, and closes at once with none', async () => {
    await openSession('recall');
    await press('Edit note');
    await editorPage();
    await press('Cancel');
    expect(asking()).toBeNull();
    await press('Edit note');
    await editorPage();
    await type('Title', 'Mitochondria, the powerhouse');

    await press('Cancel');

    expect(asking()).toBeVisible();
    await press('Discard');
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit note' })).toBeVisible();
    expect(stored()?.title).toBe('Mitochondria');
  });
});

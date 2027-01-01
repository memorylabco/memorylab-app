import { sql } from 'drizzle-orm';
import { DeviceEventEmitter } from 'react-native';
import { act, fireEvent, renderRouter, screen, waitFor } from './test/router';

import { allNotes, createDocument, type Database } from '@memorylab/storage';
import { openAppDatabase } from './storage/appDatabase';
import { content } from '@memorylab/storage/schema';
import { editorPage, editorText, typeInEditor } from './test/editorPage';
import { acceptIdToken, speech, user } from './test/fakes';
import { signedIn } from './test/signedIn';

// The tests run as iOS, which has no back button.
jest.mock('react-native/Libraries/Utilities/BackHandler', () =>
  jest.requireActual('react-native/Libraries/Utilities/BackHandler.android'),
);

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
});

async function openCapture() {
  await renderRouter('./src/app', { initialUrl: '/capture' });
  await editorPage();
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

const pressClose = () => press('Close');

// As Android sends its back button and back gesture.
const pressBack = () => act(async () => void DeviceEventEmitter.emit('hardwareBackPress'));

// As iOS does: a sheet whose dismissal is prevented springs back and reports the attempt.
async function swipeDown() {
  const [sheet] = screen.container.queryAll((node) => node.type === 'RNSModalScreen');
  if (sheet.props.gestureEnabled === false) return;
  await act(async () => {
    const event = { nativeEvent: { dismissCount: 1 } };
    if (sheet.props.preventNativeDismiss) sheet.props.onNativeDismissCancelled(event);
    else sheet.props.onDismissed(event);
  });
}

const exits = [
  ['Close', pressClose],
  ['Swiping the sheet down', swipeDown],
  ['Android’s back button', pressBack],
] as const;

const asking = () => screen.queryByRole('header', { name: 'Discard this note?' });

async function save() {
  const button = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(button).toBeEnabled(), { timeout: 5000 });
  await fireEvent.press(button);
}

test.each(exits)('%s closes capture at once when only a deck and tags are picked', async (_, leave) => {
  createDocument(db, { id: 'cells', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  await openCapture();
  await press('Deck: Ungrouped');
  await press('Cell Biology');
  await press('Add tag');
  await fireEvent.changeText(screen.getByLabelText('New tag'), 'organelles');
  await fireEvent(screen.getByLabelText('New tag'), 'submitEditing');

  await leave();

  await waitFor(() => expect(screen).toHavePathname('/'));
  expect(asking()).toBeNull();
});

test.each(exits)('%s asks before closing a note with text, and Discard closes it without saving', async (_, leave) => {
  await openCapture();
  await typeInEditor('Cristae');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());

  await leave();

  expect(asking()).toBeVisible();
  expect(screen).toHavePathname('/capture');
  await press('Discard');
  await waitFor(() => expect(screen).toHavePathname('/'));
  expect(allNotes(db, user.id)).toEqual([]);
});

test('Keep editing returns to the note with everything written and picked still there', async () => {
  createDocument(db, { id: 'cells', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  await openCapture();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await typeInEditor('Two membranes');
  await press('Deck: Ungrouped');
  await press('Cell Biology');
  await press('Add tag');
  await fireEvent.changeText(screen.getByLabelText('New tag'), 'organelles');
  await fireEvent(screen.getByLabelText('New tag'), 'submitEditing');

  await pressClose();
  await press('Keep editing');

  expect(asking()).toBeNull();
  expect(screen).toHavePathname('/capture');
  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
  expect(editorText()).toBe('Two membranes');
  await save();
  await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(1));
  expect(allNotes(db, user.id)[0]).toMatchObject({
    title: 'Mitochondria',
    content: 'Two membranes',
    topicId: 'cells',
    tags: ['organelles'],
  });
});

test('a title alone is asked about before closing', async () => {
  await openCapture();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');

  await pressClose();

  expect(asking()).toBeVisible();
});

test('a card added to a note with no text is asked about before closing', async () => {
  await openCapture();
  await press('Add flashcard');
  await fireEvent.changeText(screen.getByLabelText('Front'), 'Why folds?');
  await fireEvent.changeText(screen.getByLabelText('Back'), 'Surface area');
  await press('Add card');

  await pressClose();

  expect(asking()).toBeVisible();
});

test('a card still being written is asked about, and Keep editing returns to it as written', async () => {
  await openCapture();
  await press('Add cloze');
  await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The {{matrix}} holds');

  await swipeDown();

  expect(asking()).toBeVisible();
  await press('Keep editing');
  expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The {{matrix}} holds');
  expect(screen.getByRole('button', { name: 'Add card' })).toBeEnabled();
});

test('adding one kind of card goes on to the other when that was being written too', async () => {
  await openCapture();
  await press('Add flashcard');
  await fireEvent.changeText(screen.getByLabelText('Front'), 'Why folds?');
  await fireEvent.press(screen.getByRole('tab', { name: 'Cloze' }));
  await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The {{matrix}} holds');

  await press('Add card');

  expect(screen.getByLabelText('Front')).toHaveDisplayValue('Why folds?');
  await press('Discard');
  expect(screen.getByRole('button', { name: 'Edit cloze' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add flashcard' })).toBeVisible();
});

test('a card opened and left empty on an empty note closes at once', async () => {
  await openCapture();
  await press('Add flashcard');

  await swipeDown();

  await waitFor(() => expect(screen).toHavePathname('/'));
});

describe('Android’s back button in the card editor', () => {
  const askingOfCard = () => screen.queryByRole('header', { name: 'Discard this flashcard?' });

  async function noteWithCard(front?: string) {
    await openCapture();
    await typeInEditor('Cristae');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await press('Add flashcard');
    if (front) await fireEvent.changeText(screen.getByLabelText('Front'), front);
  }

  const backInNote = () => {
    expect(screen).toHavePathname('/capture');
    expect(screen.queryByLabelText('Front')).toBeNull();
    expect(screen.getByRole('header', { name: 'New note' })).toBeVisible();
    expect(editorText()).toBe('Cristae');
  };

  test('closes a card with nothing on it at once, and then asks about the note', async () => {
    await noteWithCard();

    await pressBack();

    backInNote();
    expect(asking()).toBeNull();
    expect(askingOfCard()).toBeNull();
    await pressBack();
    expect(asking()).toBeVisible();
  });

  test('asks about a card with writing on it, and Discard drops only the card', async () => {
    await noteWithCard('Why folds?');

    await pressBack();

    expect(askingOfCard()).toBeVisible();
    expect(asking()).toBeNull();
    await press('Keep editing');
    expect(askingOfCard()).toBeNull();
    expect(screen.getByLabelText('Front')).toHaveDisplayValue('Why folds?');
    await pressBack();
    await press('Discard');
    backInNote();
    expect(screen.getByText('Cards · 0')).toBeVisible();
    await save();
    await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(1));
    expect(allNotes(db, user.id)[0]).toMatchObject({ content: 'Cristae' });
    expect(allNotes(db, user.id)[0].flashcard?.front).toBeUndefined();
  });

  test('names the card whose writing would be lost, though the other kind is showing', async () => {
    await noteWithCard('Why folds?');
    await fireEvent.press(screen.getByRole('tab', { name: 'Cloze' }));

    await pressBack();

    expect(askingOfCard()).toBeVisible();
  });

  test('says so when Discard would drop a card of each kind, and drops both', async () => {
    await noteWithCard('Why folds?');
    await fireEvent.press(screen.getByRole('tab', { name: 'Cloze' }));
    await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The {{matrix}} holds');

    await pressBack();

    expect(screen.getByRole('header', { name: 'Discard both cards?' })).toBeVisible();
    await press('Discard');
    backInNote();
    await press('Add flashcard');
    expect(screen.getByLabelText('Front')).toHaveDisplayValue('');
  });

  test('stops dictation first, keeping the words heard on the card', async () => {
    await noteWithCard();
    await press('Dictate');
    await waitFor(() => expect(speech.listening).toBe(true));
    await act(async () => speech.say('why folds', false));

    await pressBack();

    expect(speech.listening).toBe(false);
    expect(askingOfCard()).toBeNull();
    expect(screen.getByLabelText('Front')).toHaveDisplayValue('why folds');
    await pressBack();
    expect(askingOfCard()).toBeVisible();
  });
});

test('a card written and then discarded leaves nothing to ask about', async () => {
  await openCapture();
  await press('Add flashcard');
  await fireEvent.changeText(screen.getByLabelText('Front'), 'Why folds?');
  await press('Discard');

  await pressClose();

  await waitFor(() => expect(screen).toHavePathname('/'));
});

test('dictation still listening stops when capture asks, and Keep editing keeps the words heard', async () => {
  await openCapture();
  await press('Dictate');
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say('have two membranes', false));

  await pressClose();

  expect(asking()).toBeVisible();
  expect(speech.listening).toBe(false);
  await press('Keep editing');
  expect(editorText()).toBe('have two membranes');
  await save();
  await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(1));
  expect(allNotes(db, user.id)[0].content).toBe('have two membranes');
});

test('after a note fails to save, closing capture still asks', async () => {
  db.run(sql`create trigger full_disk before insert on content begin select raise(fail, 'database or disk is full'); end`);
  await openCapture();
  await typeInEditor('Cristae');
  await save();
  expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t save this note. Try again.');

  await pressClose();

  expect(asking()).toBeVisible();
  expect(screen).toHavePathname('/capture');
});

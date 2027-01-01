import { allNotes, createDocument, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';

import { saveSession } from './auth/session';
import { openAppDatabase } from './storage/appDatabase';
import { editorPage, editorText, typeInEditor } from './test/editorPage';
import { acceptIdToken, network, speech, user, type AgentReply } from './test/fakes';
import { killApp } from './test/killApp';
import { onThePhone, reachesThePhone } from './test/onThePhone';
import { act, configure, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { signedIn, syncedBefore } from './test/signedIn';

// Storage, the editor's page and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });

let db: Database;

beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.run(sql`drop trigger if exists full_disk`);
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'd-cell', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  createDocument(db, { id: 'd-gen', userId: user.id, contentType: 'deck', title: 'Genetics' });
});

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

// renderRouter fakes the timers, and a wait would then run out before Study AI's real work is done.
async function open(url: string) {
  await renderRouter('./src/app', { initialUrl: url });
  jest.useRealTimers();
}

async function openForm(url: string) {
  await renderRouter('./src/app', { initialUrl: url });
  await editorPage();
  jest.useRealTimers();
}

async function save() {
  const button = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(button).toBeEnabled());
  await fireEvent.press(button);
}

async function addTag(tag: string) {
  await press('Add tag');
  await type('New tag', tag);
  await fireEvent(screen.getByLabelText('New tag'), 'submitEditing');
}

describe('a new note, once the app is closed half-way', () => {
  test('comes back with its title, text, deck, tags and cards, and can be saved', async () => {
    await openForm('/capture');
    await type('Title', 'Mitochondria');
    await typeInEditor('Two membranes');
    await reachesThePhone(db, 'Two membranes');
    await press('Deck: Ungrouped');
    await press('Cell Biology');
    await addTag('organelles');
    await press('Add flashcard');
    await type('Front', 'Why folds?');
    await type('Back', 'Surface area');
    await press('Add card');

    await killApp(db);
    await openForm('/capture');

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
    expect(editorText()).toBe('Two membranes');
    expect(allNotes(db, user.id)).toEqual([]);
    await save();
    await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(1));
    expect(allNotes(db, user.id)[0]).toMatchObject({
      title: 'Mitochondria',
      content: 'Two membranes',
      topicId: 'd-cell',
      tags: ['organelles'],
      flashcard: { front: 'Why folds?', back: 'Surface area', hint: '' },
    });
  });

  test('comes back with the card still being written', async () => {
    await openForm('/capture');
    await type('Title', 'Mitochondria');
    await press('Add flashcard');
    await fireEvent.press(screen.getByRole('tab', { name: 'Cloze' }));
    await type('Cloze text', 'The {{matrix}} holds');

    await killApp(db);
    await openForm('/capture');

    expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The {{matrix}} holds');
    await press('Add card');
    expect(screen.getByRole('button', { name: 'Edit cloze' })).toBeVisible();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
  });

  test('is what Study AI’s button offers to go on with', async () => {
    await openForm('/capture');
    await type('Title', 'Mitochondria');
    await killApp(db);

    await open('/');
    await press('New note');
    await press('Continue your note');

    await editorPage();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
  });

  test.each([
    ['discarded', async () => {
      await press('Close');
      await press('Discard');
    }],
    ['saved', save],
  ])('doesn’t come back once %s', async (_, finish) => {
    await openForm('/capture');
    await typeInEditor('Two membranes');
    await reachesThePhone(db, 'Two membranes');
    await killApp(db);
    await openForm('/capture');
    await finish();
    await waitFor(() => expect(screen).toHavePathname('/'));

    await killApp(db);
    await openForm('/capture');

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('');
    expect(editorText()).toBe('');
  });

  test('keeps its writing when saving fails', async () => {
    db.run(sql`create trigger full_disk before insert on content begin select raise(fail, 'database or disk is full'); end`);
    await openForm('/capture');
    await typeInEditor('Two membranes');
    await save();
    await screen.findByText('Memory Lab couldn’t save this note. Try again.');

    await killApp(db);
    await openForm('/capture');

    expect(editorText()).toBe('Two membranes');
  });

  test.each([
    ['another deck', '/capture?deck=d-cell', 'Cell Biology'],
    ['no deck', '/capture', 'Ungrouped'],
  ])('comes back in the deck it was in, %s, when New note is opened from a deck', async (_, from, deck) => {
    await openForm(from);
    await type('Title', 'Mitochondria');
    await killApp(db);

    await openForm('/capture?deck=d-gen');

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
    expect(screen.getByRole('button', { name: `Deck: ${deck}` })).toBeVisible();
  });

  test('comes back in no deck when its deck was deleted since', async () => {
    await openForm('/capture');
    await type('Title', 'Mitochondria');
    await press('Deck: Ungrouped');
    await press('Cell Biology');
    await killApp(db);
    updateDocument(db, user.id, 'd-cell', { _deleted: true });

    await openForm('/capture');
    await typeInEditor('Two membranes');
    await save();

    await waitFor(() => expect(allNotes(db, user.id)).toHaveLength(1));
    expect(allNotes(db, user.id)[0].topicId).toBeNull();
  });
});

const flashcard = { front: 'What folds into cristae?', back: 'The inner membrane', hint: 'Not the outer one' };

function seedNote(fields: Record<string, unknown> = {}) {
  createDocument(db, {
    id: 'n-mito',
    userId: user.id,
    contentType: 'note',
    title: 'Mitochondria',
    content: 'Two membranes, folded into cristae.',
    tags: ['organelles'],
    topicId: 'd-cell',
    flashcard,
    ...fields,
  });
}

const storedNote = () => getDocument(db, user.id, 'n-mito');
const changedElsewhere =
  'This note was changed somewhere else while you were editing it. Your changes aren’t saved yet. Save to keep your version, or close and discard it to use the other.';

const cardChangedElsewhere =
  'This note was changed somewhere else while you were editing it. Your changes aren’t saved yet. Keep your version with the button below, or discard it to use the other.';

describe('changes to a note, once the app is closed half-way', () => {
  test('come back when the note is opened again, and can be saved', async () => {
    seedNote();
    await openForm('/note/n-mito');
    await type('Title', 'Mitochondria, the powerhouse');
    await typeInEditor('Two membranes and a matrix.');
    await reachesThePhone(db, 'Two membranes and a matrix.');
    await press('Deck: Cell Biology');
    await press('Genetics');
    await addTag('energy');
    await press('Edit flashcard');
    await type('Back', 'The inner one');
    await press('Done');

    await killApp(db);
    expect(storedNote()).toMatchObject({ title: 'Mitochondria', topicId: 'd-cell', flashcard });
    await openForm('/note/n-mito');

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria, the powerhouse');
    expect(editorText()).toBe('Two membranes and a matrix.');
    expect(screen.queryByText(changedElsewhere)).toBeNull();
    await save();
    await waitFor(() => expect(storedNote()?.title).toBe('Mitochondria, the powerhouse'));
    expect(storedNote()).toMatchObject({
      content: 'Two membranes and a matrix.',
      topicId: 'd-gen',
      tags: ['organelles', 'energy'],
      flashcard: { ...flashcard, back: 'The inner one' },
    });
  });

  test('come back with the note moved out of its deck', async () => {
    seedNote();
    await openForm('/note/n-mito');
    await press('Deck: Cell Biology');
    await press('Ungrouped');

    await killApp(db);
    await openForm('/note/n-mito');

    expect(screen.getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
  });

  test('come back with the card being edited', async () => {
    seedNote();
    await openForm('/note/n-mito');
    await press('Edit flashcard');
    await type('Back', 'The inner one');

    await killApp(db);
    await openForm('/note/n-mito');

    expect(screen.getByRole('header', { name: 'Edit card' })).toBeVisible();
    expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner one');
  });

  test.each([
    ['discarded', async () => {
      await press('Close');
      await press('Discard');
    }],
    ['put back as they were', () => type('Title', 'Mitochondria')],
  ])('don’t come back once %s', async (_, finish) => {
    seedNote();
    await openForm('/note/n-mito');
    await type('Title', 'Changed my mind');
    await killApp(db);
    await openForm('/note/n-mito');
    await finish();

    await killApp(db);
    await openForm('/note/n-mito');

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
  });

  test('don’t come back over a change made since they were saved', async () => {
    seedNote();
    await openForm('/note/n-mito');
    await type('Title', 'Mitochondria, the powerhouse');
    await save();
    await waitFor(() => expect(storedNote()?.title).toBe('Mitochondria, the powerhouse'));
    updateDocument(db, user.id, 'n-mito', { title: 'Renamed on the web' });

    await killApp(db);
    await openForm('/note/n-mito');

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Renamed on the web');
  });

  test('come back without a card only opened, which another device has changed since', async () => {
    seedNote();
    await openForm('/note/n-mito');
    await type('Title', 'Mitochondria, the powerhouse');
    await press('Edit flashcard');
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { flashcard: { ...flashcard, back: 'Rewritten on the web' } });

    await openForm('/note/n-mito');

    expect(screen.queryByText(changedElsewhere)).toBeNull();
    await save();
    await waitFor(() => expect(storedNote()?.title).toBe('Mitochondria, the powerhouse'));
    expect(storedNote()?.flashcard).toEqual({ ...flashcard, back: 'Rewritten on the web' });
  });

  // Leaves both kinds of card half-written, the cloze in front, then has another device add a flashcard.
  async function leaveBothCards() {
    seedNote({ flashcard: undefined });
    await openForm('/note/n-mito');
    await press('Add flashcard');
    await type('Front', 'Why folds?');
    await fireEvent.press(screen.getByRole('tab', { name: 'Cloze' }));
    await type('Cloze text', 'The {{matrix}} holds');
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { flashcard });
    await openForm('/note/n-mito');
  }

  test('come back with a new card’s editor holding all that was written for either kind, and say which another device added since', async () => {
    await leaveBothCards();

    expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The {{matrix}} holds');
    expect(screen.queryByText(cardChangedElsewhere)).toBeNull();
    await press('Add card');
    expect(screen.getByLabelText('Front')).toHaveDisplayValue('Why folds?');
    expect(screen.getByText(cardChangedElsewhere)).toBeVisible();
    await press('Discard');
    await save();
    await waitFor(() => expect(storedNote()?.cloze?.text).toBe('The {{matrix}} holds'));
    expect(storedNote()?.flashcard).toEqual(flashcard);
  });

  test('come back with one kind of card still being written after the other is removed', async () => {
    await leaveBothCards();
    await fireEvent.press(screen.getByRole('tab', { name: 'Flashcard' }));
    await press('Remove card');

    expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The {{matrix}} holds');
    await killApp(db);
    await openForm('/note/n-mito');
    expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The {{matrix}} holds');
  });

  test('say nothing of a card changed somewhere else once that change was discarded', async () => {
    await leaveBothCards();
    await press('Discard');
    await press('Edit flashcard');
    await type('Back', 'The inner one');
    expect(screen.queryByText(cardChangedElsewhere)).toBeNull();

    await killApp(db);
    await openForm('/note/n-mito');

    expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner one');
    expect(screen.queryByText(cardChangedElsewhere)).toBeNull();
  });

  test('say nothing of a title changed somewhere else once that title is taken', async () => {
    seedNote();
    await openForm('/note/n-mito');
    await type('Title', 'Mitochondria, the powerhouse');
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { title: 'Renamed on the web' });
    await openForm('/note/n-mito');
    expect(screen.getByText(changedElsewhere)).toBeVisible();

    await type('Title', 'Renamed on the web');
    await press('Remove tag organelles');

    expect(screen.queryByText(changedElsewhere)).toBeNull();
  });

  test('stay with their own note', async () => {
    seedNote();
    createDocument(db, { id: 'n-ribo', userId: user.id, contentType: 'note', title: 'Ribosomes', content: 'Make proteins.' });
    await openForm('/note/n-mito');
    await type('Title', 'Mitochondria, the powerhouse');

    await killApp(db);
    await openForm('/note/n-ribo');

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Ribosomes');
  });

  test('come back beside what another device changed since, without undoing it', async () => {
    seedNote();
    await openForm('/note/n-mito');
    await type('Title', 'Mitochondria, the powerhouse');
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { content: 'Rewritten on the web.', tags: ['synced'] });

    await openForm('/note/n-mito');

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria, the powerhouse');
    expect(editorText()).toBe('Rewritten on the web.');
    expect(screen.queryByText(changedElsewhere)).toBeNull();
    await save();
    await waitFor(() => expect(storedNote()?.title).toBe('Mitochondria, the powerhouse'));
    expect(storedNote()).toMatchObject({ content: 'Rewritten on the web.', tags: ['synced'] });
  });

  test('say so when another device changed the same text since, and Discard uses the other version', async () => {
    seedNote();
    await openForm('/note/n-mito');
    await type('Title', 'Mitochondria, the powerhouse');
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { title: 'Renamed on the web' });

    await openForm('/note/n-mito');

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria, the powerhouse');
    expect(screen.getByText(changedElsewhere)).toBeVisible();
    await press('Close');
    await press('Discard');
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(storedNote()?.title).toBe('Renamed on the web');
    await killApp(db);
    await openForm('/note/n-mito');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Renamed on the web');
  });
});

const notSavedYet = 'These changes aren’t saved yet.';

describe('changes that come back unsaved', () => {
  const reviewData = { easeFactor: 2.3, interval: 4, repetitions: 3, nextReviewDate: '2026-01-01T09:00:00.000Z' };
  const openNote = () => openForm('/note/n-mito');
  const said = () => screen.queryByText(notSavedYet);

  async function leaveTitle() {
    seedNote();
    await openNote();
    await type('Title', 'Mitochondria, the powerhouse');
    expect(said()).toBeNull();
    await killApp(db);
    await openNote();
  }

  test('are said to be in Edit note, until they are put back as the note was', async () => {
    await leaveTitle();

    expect(said()).toBeVisible();
    await type('Title', 'Mitochondria');
    expect(said()).toBeNull();
  });

  test.each([
    ['saved', save],
    ['discarded', async () => {
      await press('Close');
      await press('Discard');
    }],
  ])('are said no more once %s', async (_, finish) => {
    await leaveTitle();
    expect(said()).toBeVisible();
    await finish();
    await waitFor(() => expect(screen).toHavePathname('/'));
    await killApp(db);

    await openNote();

    expect(said()).toBeNull();
  });

  test('are said to be only once when they are to text changed somewhere else too', async () => {
    await leaveTitle();
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { title: 'Renamed on the web' });

    await openNote();

    expect(screen.getByText(changedElsewhere)).toBeVisible();
    expect(said()).toBeNull();
  });

  test('are said to be over a card left open in Edit note, and in the note once it is done', async () => {
    seedNote();
    await openNote();
    await press('Edit flashcard');
    await type('Back', 'The inner one');
    await killApp(db);
    await openNote();

    expect(screen.getByRole('header', { name: 'Edit card' })).toBeVisible();
    expect(screen.getAllByText(notSavedYet)).toHaveLength(1);
    await press('Done');
    expect(said()).toBeVisible();
  });

  test('are not said of a card discarded and then edited afresh', async () => {
    seedNote();
    await openNote();
    await press('Edit flashcard');
    await type('Back', 'The inner one');
    await killApp(db);
    await openNote();
    await press('Discard');
    expect(said()).toBeNull();

    await press('Edit flashcard');
    await type('Hint (optional)', 'Folded');

    expect(screen.getByRole('header', { name: 'Edit card' })).toBeVisible();
    expect(said()).toBeNull();
  });

  test.each([
    ['a note', 'recall', 'Edit note', () => type('Title', 'Mitochondria, the powerhouse'), { flashcard: undefined }],
    ['a card', 'flashcard', 'Edit flashcard', () => type('Back', 'The inner one'), {}],
  ])('are said to be when %s is edited again in a revision session', async (_, card, edit, change, fields) => {
    seedNote({ reviewData, ...fields });
    const openEditor = async () => {
      await open(`/revision?note=n-mito&card=${card}`);
      await press(edit);
      if (edit === 'Edit note') await editorPage();
    };
    await openEditor();
    await change();
    expect(said()).toBeNull();
    await killApp(db);

    await openEditor();

    expect(said()).toBeVisible();
  });

  test('are not said to be over new words from a revision card, when only a move to another deck was left', async () => {
    seedNote({ reviewData, flashcard: undefined });
    await openNote();
    await press('Deck: Cell Biology');
    await press('Genetics');
    await killApp(db);
    await open('/revision?note=n-mito&card=recall');
    await press('Edit note');
    await editorPage();

    await type('Title', 'Mitochondria, the powerhouse');

    expect(said()).toBeNull();
  });

  test('are not said to be over a flashcard just changed from its revision card, when only a move to another deck was left', async () => {
    seedNote({ reviewData });
    await openNote();
    await press('Deck: Cell Biology');
    await press('Genetics');
    await killApp(db);
    await open('/revision?note=n-mito&card=flashcard');
    await press('Edit flashcard');

    await type('Back', 'The inner one');

    expect(said()).toBeNull();
  });
});

describe('an edit made during a revision session, once the app is closed half-way', () => {
  const reviewData = { easeFactor: 2.3, interval: 4, repetitions: 3, nextReviewDate: '2026-01-01T09:00:00.000Z' };

  test('to a card comes back when Edit is pressed again, until it is discarded', async () => {
    seedNote({ reviewData });
    await open('/revision?note=n-mito&card=flashcard');
    await press('Edit flashcard');
    await type('Back', 'The inner one');

    await killApp(db);
    await open('/revision?note=n-mito&card=flashcard');
    await press('Edit flashcard');

    expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner one');
    await press('Discard');
    await press('Edit flashcard');
    expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner membrane');
  });

  test('to a card says so when another device changed that card since, and leaves the note’s other card alone', async () => {
    const cloze = { title: '', text: 'The {{matrix}} holds', answers: ['matrix'] };
    seedNote({ reviewData, cloze });
    await open('/revision?note=n-mito&card=flashcard');
    await press('Edit flashcard');
    await type('Back', 'The inner one');
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { cloze: { ...cloze, title: 'Matrix' } });

    await open('/revision?note=n-mito&card=flashcard');
    await press('Edit flashcard');
    expect(screen.queryByText(cardChangedElsewhere)).toBeNull();
    await type('Back', flashcard.back);
    await killApp(db);
    await open('/revision?note=n-mito&card=flashcard');
    await press('Edit flashcard');
    await type('Back', 'The inner one');
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { flashcard: { ...flashcard, back: 'Rewritten on the web' } });
    await open('/revision?note=n-mito&card=flashcard');
    await press('Edit flashcard');

    expect(screen.getByLabelText('Back')).toHaveDisplayValue('The inner one');
    expect(screen.getByText(cardChangedElsewhere)).toBeVisible();
    await press('Discard');
    expect(storedNote()?.flashcard?.back).toBe('Rewritten on the web');
  });

  test('to a card doesn’t come back once saved', async () => {
    seedNote({ reviewData });
    await open('/revision?note=n-mito&card=flashcard');
    await press('Edit flashcard');
    await type('Back', 'The inner one');
    await press('Done');
    updateDocument(db, user.id, 'n-mito', { flashcard: { ...flashcard, back: 'Rewritten on the web' } });

    await killApp(db);
    await open('/revision?note=n-mito&card=flashcard');
    await press('Edit flashcard');

    expect(screen.getByLabelText('Back')).toHaveDisplayValue('Rewritten on the web');
  });

  test('to a note’s title and text comes back when Edit is pressed again, and can be saved', async () => {
    seedNote({ reviewData, flashcard: undefined });
    await open('/revision?note=n-mito&card=recall');
    await press('Edit note');
    await editorPage();
    await type('Title', 'Mitochondria, the powerhouse');
    await typeInEditor('Two membranes and a matrix.');
    await reachesThePhone(db, 'Two membranes and a matrix.');

    await killApp(db);
    await open('/revision?note=n-mito&card=recall');
    await press('Edit note');
    await editorPage();

    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria, the powerhouse');
    expect(editorText()).toBe('Two membranes and a matrix.');
    await save();
    await waitFor(() => expect(storedNote()?.content).toBe('Two membranes and a matrix.'));
    await press('Edit note');
    await editorPage();
    await press('Cancel');
    expect(screen.queryByText('Discard your changes?')).toBeNull();
  });
});

describe('changes left to a note’s text, in Edit note or from its revision card', () => {
  const reviewData = { easeFactor: 2.3, interval: 4, repetitions: 3, nextReviewDate: '2026-01-01T09:00:00.000Z' };

  async function openFromCard() {
    await open('/revision?note=n-mito&card=recall');
    await press('Edit note');
    await editorPage();
  }

  async function leaveText(openIt: () => Promise<void>) {
    await openIt();
    await type('Title', 'Mitochondria, the powerhouse');
    await typeInEditor('Two membranes and a matrix.');
    await reachesThePhone(db, 'Two membranes and a matrix.');
    await killApp(db);
  }

  const openNote = () => openForm('/note/n-mito');
  const title = () => screen.getByLabelText('Title');

  beforeEach(() => seedNote({ reviewData, flashcard: undefined }));

  test.each([
    ['from its card show in Edit note', openFromCard, openNote],
    ['in Edit note show from its card', openNote, openFromCard],
  ])('%s, and saved there are gone from both', async (_, leaveIn, openIn) => {
    await leaveText(leaveIn);
    await openIn();

    expect(title()).toHaveDisplayValue('Mitochondria, the powerhouse');
    expect(editorText()).toBe('Two membranes and a matrix.');
    await save();
    await waitFor(() => expect(storedNote()).toMatchObject({ title: 'Mitochondria, the powerhouse', content: 'Two membranes and a matrix.' }));
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { title: 'Renamed on the web' });
    for (const openAgain of [openNote, openFromCard]) {
      await openAgain();
      expect(title()).toHaveDisplayValue('Renamed on the web');
      await killApp(db);
    }
  });

  test.each([
    ['from its card', openFromCard, openNote, 'Close'],
    ['in Edit note', openNote, openFromCard, 'Cancel'],
  ])('%s, discarded in the other place, are gone from both', async (_, leaveIn, openIn, close) => {
    await leaveText(leaveIn);
    await openIn();
    await press(close);
    await press('Discard');

    await killApp(db);
    for (const openAgain of [openNote, openFromCard]) {
      await openAgain();
      expect(title()).toHaveDisplayValue('Mitochondria');
      await killApp(db);
    }
  });

  // Leaves the note moved to another deck in Edit note, which its card's editor doesn't show.
  async function leaveDeck() {
    await openNote();
    await press('Deck: Cell Biology');
    await press('Genetics');
    await killApp(db);
  }

  test.each([
    ['saved', async () => {
      await type('Title', 'Mitochondria, the powerhouse');
      await save();
      await waitFor(() => expect(storedNote()?.title).toBe('Mitochondria, the powerhouse'));
    }, 'Mitochondria, the powerhouse'],
    ['discarded', async () => {
      await type('Title', 'Changed my mind');
      await press('Cancel');
      await press('Discard');
    }, 'Mitochondria'],
    ['left as it was', async () => {
      await press('Cancel');
      expect(screen.queryByText('Discard your changes?')).toBeNull();
    }, 'Mitochondria'],
  ])('from its card, once %s, leave the note’s move to another deck waiting in Edit note', async (_, finish, kept) => {
    await leaveDeck();
    await openFromCard();
    await finish();

    await killApp(db);
    expect(storedNote()?.topicId).toBe('d-cell');
    await openNote();
    expect(title()).toHaveDisplayValue(kept);
    expect(screen.getByRole('button', { name: 'Deck: Genetics' })).toBeVisible();
    expect(screen.queryByText(changedElsewhere)).toBeNull();
    await save();
    await waitFor(() => expect(storedNote()).toMatchObject({ title: kept, topicId: 'd-gen' }));
  });
});

describe('changes left to a note’s cards, in Edit note or from its revision card', () => {
  const reviewData = { easeFactor: 2.3, interval: 4, repetitions: 3, nextReviewDate: '2026-01-01T09:00:00.000Z' };
  const cloze = { title: '', text: 'The {{matrix}} holds', answers: ['matrix'] };
  const both = {
    flashcard: { edit: 'Edit flashcard', field: 'Back', was: flashcard.back, typed: 'The inner one', stored: () => storedNote()?.flashcard?.back },
    cloze: { edit: 'Edit cloze', field: 'Cloze text', was: cloze.text, typed: 'The {{matrix}} is inside', stored: () => storedNote()?.cloze?.text },
  };
  type Kind = keyof typeof both;

  beforeEach(() => seedNote({ reviewData, cloze }));

  async function openFromCard(kind: Kind) {
    await open(`/revision?note=n-mito&card=${kind}`);
    await press(both[kind].edit);
  }
  // A card left half-written opens again with the note.
  async function openInNote(kind: Kind) {
    await openForm('/note/n-mito');
    if (!screen.queryByRole('header', { name: 'Edit card' })) await press(both[kind].edit);
  }
  const shows = (kind: Kind, text: string) => expect(screen.getByLabelText(both[kind].field)).toHaveDisplayValue(text);
  const typeCard = (kind: Kind) => type(both[kind].field, both[kind].typed);

  const ways = (['flashcard', 'cloze'] as const).flatMap((kind) => [
    [kind, 'from its revision card show in Edit note', openFromCard, openInNote] as const,
    [kind, 'in Edit note show from its revision card', openInNote, openFromCard] as const,
  ]);

  test.each(ways)('to a %s %s, and discarded there are gone from both', async (kind, _, leaveIn, openIn) => {
    await leaveIn(kind);
    await typeCard(kind);
    await killApp(db);

    await openIn(kind);
    shows(kind, both[kind].typed);
    await press('Discard');
    await killApp(db);

    for (const openAgain of [openFromCard, openInNote]) {
      await openAgain(kind);
      shows(kind, both[kind].was);
      await killApp(db);
    }
  });

  test.each(ways)('to a %s %s, and saved there are gone from both', async (kind, _, leaveIn, openIn) => {
    await leaveIn(kind);
    await typeCard(kind);
    await killApp(db);

    await openIn(kind);
    await press('Done');
    if (openIn === openInNote) await save();
    await waitFor(() => expect(both[kind].stored()).toBe(both[kind].typed));
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { flashcard, cloze });

    for (const openAgain of [openFromCard, openInNote]) {
      await openAgain(kind);
      shows(kind, both[kind].was);
      await killApp(db);
    }
  });

  test('accepted in Edit note but not saved with it show from the revision card, and saving there keeps them', async () => {
    await openInNote('flashcard');
    await typeCard('flashcard');
    await press('Done');
    await killApp(db);

    await openFromCard('flashcard');
    shows('flashcard', 'The inner one');
    await killApp(db);
    await openForm('/note/n-mito');
    expect(screen.queryByRole('header', { name: 'Edit card' })).toBeNull();
    await killApp(db);

    await openFromCard('flashcard');
    shows('flashcard', 'The inner one');
    await press('Done');

    await waitFor(() => expect(storedNote()?.flashcard?.back).toBe('The inner one'));
  });

  // Leaves a deck, a title and the cloze changed in Edit note, none of which the flashcard's editor shows.
  async function leaveTheRest() {
    await openForm('/note/n-mito');
    await type('Title', 'Mitochondria, the powerhouse');
    await press('Deck: Cell Biology');
    await press('Genetics');
    await press('Edit cloze');
    await typeCard('cloze');
    await killApp(db);
  }

  test.each([
    ['saved', async () => {
      await typeCard('flashcard');
      await press('Done');
      await waitFor(() => expect(storedNote()?.flashcard?.back).toBe('The inner one'));
    }, 'The inner one'],
    ['discarded', async () => {
      await typeCard('flashcard');
      await press('Discard');
    }, flashcard.back],
    ['closed as it was', () => press('Discard'), flashcard.back],
  ])('from the flashcard, once %s, leave the note’s other changes waiting in Edit note', async (_, finish, back) => {
    await leaveTheRest();
    await openFromCard('flashcard');
    shows('flashcard', flashcard.back);
    await finish();
    await killApp(db);
    expect(storedNote()).toMatchObject({ title: 'Mitochondria', topicId: 'd-cell', cloze });

    await openInNote('cloze');
    shows('cloze', both.cloze.typed);
    expect(screen.queryByText(cardChangedElsewhere)).toBeNull();
    await press('Done');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria, the powerhouse');
    await save();

    await waitFor(() => expect(storedNote()).toMatchObject({ title: 'Mitochondria, the powerhouse', topicId: 'd-gen' }));
    expect(storedNote()?.cloze?.text).toBe(both.cloze.typed);
    expect(storedNote()?.flashcard?.back).toBe(back);
  });

  test('a flashcard removed in Edit note but not saved opens from its revision card as it is stored, and closing that keeps it removed', async () => {
    await openInNote('flashcard');
    await press('Remove card');
    await killApp(db);

    await openFromCard('flashcard');
    shows('flashcard', flashcard.back);
    await press('Discard');
    await killApp(db);

    await openForm('/note/n-mito');
    expect(screen.queryByRole('button', { name: 'Edit flashcard' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit cloze' })).toBeVisible();
  });

  test('a flashcard removed in Edit note but not saved is kept once it is saved from its revision card', async () => {
    await openInNote('flashcard');
    await press('Remove card');
    await killApp(db);

    await openFromCard('flashcard');
    await typeCard('flashcard');
    await press('Done');
    await waitFor(() => expect(storedNote()?.flashcard?.back).toBe('The inner one'));
    await killApp(db);

    await openInNote('flashcard');
    shows('flashcard', 'The inner one');
  });

  test('to a flashcard say so in Edit note when another device has changed it since', async () => {
    await openFromCard('flashcard');
    await typeCard('flashcard');
    await killApp(db);
    updateDocument(db, user.id, 'n-mito', { flashcard: { ...flashcard, back: 'Rewritten on the web' } });

    await openInNote('flashcard');

    shows('flashcard', 'The inner one');
    expect(screen.getByText(cardChangedElsewhere)).toBeVisible();
  });
});

test('an edit left in a revision session keeps what another device changed in the note since', async () => {
  seedNote({ flashcard: undefined });
  await open('/revision?note=n-mito&card=recall');
  await press('Edit note');
  await editorPage();
  await type('Title', 'Mitochondria, the powerhouse');
  await killApp(db);
  updateDocument(db, user.id, 'n-mito', { content: 'Rewritten on the web.' });

  await open('/revision?note=n-mito&card=recall');
  await press('Edit note');
  await editorPage();

  expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria, the powerhouse');
  expect(editorText()).toBe('Rewritten on the web.');
});

const ubiquitous = {
  title: 'Ubiquitous',
  content: 'Found everywhere at once.',
  deckId: null,
  flashcard: { front: 'What does "ubiquitous" mean?', back: 'Found everywhere', hint: '' },
};

// Drafts one note for a message, and says it did.
function model(until?: Promise<void>) {
  network.model = () => '';
  network.agent = (request): AgentReply =>
    request.messages.at(-1)!.role === 'tool'
      ? { tokens: ['Here is your draft.'] }
      : { toolCalls: [{ id: 'call_1', name: 'draft_note', arguments: JSON.stringify({ ...ubiquitous, subject: 'English vocabulary', deckSubject: null, deckFits: false }) }], until };
}

async function openStudyAi() {
  await open('/');
  await press('New note');
  await screen.findByLabelText('Message');
}

async function send(message: string) {
  await type('Message', message);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
  await press('Send');
}

const message = () => screen.getByLabelText('Message');
const draft = async (title = 'Ubiquitous') => within(await screen.findByLabelText(`Draft: ${title}`));

describe('what is typed to Study AI', () => {
  test('is in its box again after the app is closed', async () => {
    await openStudyAi();
    await type('Message', 'Add the word ubiq');

    await killApp(db);
    await openStudyAi();

    expect(message()).toHaveDisplayValue('Add the word ubiq');
  });

  test('is in its box again after Study AI is closed, until it is cleared', async () => {
    await openStudyAi();
    await type('Message', 'Add the word ubiq');
    await press('Close');
    await press('New note');
    expect(await screen.findByLabelText('Message')).toHaveDisplayValue('Add the word ubiq');

    await type('Message', '');
    await press('Close');
    await press('New note');

    expect(await screen.findByLabelText('Message')).toHaveDisplayValue('');
  });

  test('comes back in the conversation it was for', async () => {
    model();
    await openStudyAi();
    await send('Add the word ubiquitous');
    await screen.findByText('Here is your draft.');
    await type('Message', 'Make it simp');

    await killApp(db);
    await openStudyAi();

    expect(await screen.findByText('Here is your draft.')).toBeVisible();
    expect(message()).toHaveDisplayValue('Make it simp');
    await (await draft()).findByRole('button', { name: 'Save' });
  });

  test('is in its box again when the app is closed before the answer', async () => {
    model(new Promise(() => {}));
    await openStudyAi();
    await send('Add the word ubiquitous');
    await screen.findByText('Thinking…');

    await killApp(db);
    model();
    await openStudyAi();

    await waitFor(() => expect(message()).toHaveDisplayValue('Add the word ubiquitous'));
  });

  test('doesn’t come back once answered', async () => {
    model();
    await openStudyAi();
    await send('Add the word ubiquitous');
    await screen.findByText('Here is your draft.');

    await killApp(db);
    await openStudyAi();

    expect(message()).toHaveDisplayValue('');
    expect(screen.getByText('What do you want to ask or remember?')).toBeVisible();
  });
});

describe('a Study AI draft being edited', () => {
  async function editDraft() {
    model();
    await openStudyAi();
    await send('Add the word ubiquitous');
    await fireEvent.press((await draft()).getByRole('button', { name: 'Edit' }));
    await editorPage();
    await type('Title', 'Ubiquitous (adj.)');
  }

  const formSave = () => screen.getAllByRole('button', { name: 'Save' }).at(-1)!;
  const formOpen = () => screen.queryByRole('header', { name: 'New note' });

  test('opens again over its conversation after the app is closed, and can be saved', async () => {
    await editDraft();

    await killApp(db);
    await openStudyAi();

    await editorPage();
    expect(formOpen()).toBeVisible();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Ubiquitous (adj.)');
    await waitFor(() => expect(formSave()).toBeEnabled());
    await fireEvent.press(formSave());
    expect(await (await draft('Ubiquitous (adj.)')).findByText('Saved · first review tomorrow')).toBeVisible();
    expect(allNotes(db, user.id).map((note) => note.title)).toEqual(['Ubiquitous (adj.)']);

    await killApp(db);
    await openStudyAi();
    expect(screen.getByText('What do you want to ask or remember?')).toBeVisible();
    expect(formOpen()).toBeNull();
  });

  test('is asked about within its own modal, as iOS leaves a blank screen when two close together', async () => {
    await editDraft();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);

    const modals = [];
    let node = screen.getByRole('header', { name: 'Discard your changes?' }).parent;
    for (; node; node = node.parent) if (node.type === 'Modal') modals.push(node);
    expect(modals).toHaveLength(1);
  });

  test('is asked about over a form a screen reader can’t reach, and Android’s back goes on with it', async () => {
    await editDraft();
    const form = screen.getAllByLabelText('Title').at(-1)!;
    let modal = form.parent!;
    while (modal.type !== 'Modal') modal = modal.parent!;

    await act(async () => modal.props.onRequestClose());
    expect(screen.getByRole('header', { name: 'Discard your changes?' })).toBeVisible();
    expect(screen.queryByLabelText('Title')).toBeNull();

    await act(async () => modal.props.onRequestClose());
    expect(screen.queryByRole('header', { name: 'Discard your changes?' })).toBeNull();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Ubiquitous (adj.)');
  });

  test('is left open by Android’s back in its card editor, which asks about the card alone', async () => {
    await editDraft();
    let modal = screen.getAllByLabelText('Title').at(-1)!.parent!;
    while (modal.type !== 'Modal') modal = modal.parent!;
    const back = () => act(async () => modal.props.onRequestClose());
    await press('Add cloze');
    await fireEvent.changeText(screen.getByLabelText('Cloze text'), 'The {{matrix}} holds');

    await back();
    expect(screen.getByRole('header', { name: 'Discard this cloze card?' })).toBeVisible();
    await back();
    expect(screen.queryByRole('header', { name: 'Discard this cloze card?' })).toBeNull();
    expect(screen.getByLabelText('Cloze text')).toHaveDisplayValue('The {{matrix}} holds');

    await back();
    await press('Discard');
    expect(screen.queryByLabelText('Cloze text')).toBeNull();
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Ubiquitous (adj.)');
  });

  test('asks before it closes with changes, and Discard keeps the draft as it was', async () => {
    await editDraft();

    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(screen.getByRole('header', { name: 'Discard your changes?' })).toBeVisible();
    await press('Keep editing');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Ubiquitous (adj.)');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    await press('Discard');

    await waitFor(() => expect(formOpen()).toBeNull());
    expect((await draft()).getByRole('button', { name: 'Save' })).toBeEnabled();
    await killApp(db);
    await openStudyAi();
    expect(formOpen()).toBeNull();
  });
});

describe('what was being written on this phone', () => {
  async function leaveWriting() {
    seedNote();
    db.update(content).set({ pendingPush: false }).where(and(eq(content.userId, user.id))).run();
    await openForm('/capture');
    await type('Title', 'Secret new note');
    await killApp(db);
    await openForm('/note/n-mito');
    await type('Title', 'Secret change');
    await killApp(db);
    await openStudyAi();
    await type('Message', 'Secret question');
    await killApp(db);
    expect(onThePhone(db).match(/Secret/g)).toHaveLength(3);
    db.update(content).set({ pendingPush: false }).run();
  }

  async function signInAgain(as = user) {
    await saveSession({ user: as, idToken: 'stored-id-token', refreshToken: 'stored-refresh-token', expiresAt: Date.now() + 60 * 60 * 1000 });
    await syncedBefore(as.id);
  }

  test('is gone once the account signs out, for the next person and for the same one', async () => {
    await leaveWriting();
    await open('/profile');
    await press('Sign out');
    await screen.findByRole('button', { name: 'Continue with Google' });

    expect(onThePhone(db)).not.toContain('Secret');
    await killApp(db);
    await signInAgain();
    await openForm('/capture');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('');
  });

  test('is gone once the account is deleted', async () => {
    await leaveWriting();
    await open('/profile');
    await press('Delete account…');
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'I understand this can’t be undone.' }));
    await press('Delete my account');
    await screen.findByRole('button', { name: 'Continue with Google' });

    expect(onThePhone(db)).not.toContain('Secret');
  });

  test('stays for its account alone when the sign-in is lost as it is written, and goes once that account signs out', async () => {
    let refuse!: () => void;
    network.heldPath = { path: '/authenticate/refresh', until: new Promise((resolve) => (refuse = resolve)) };
    await saveSession({ user, idToken: 'expired-id', refreshToken: 'rejected-refresh', expiresAt: Date.now() - 1000 });
    await openForm('/capture');
    await type('Title', 'Secret new note');

    await act(async () => refuse());
    await screen.findByRole('button', { name: 'Continue with Google' });
    await killApp(db);
    await signInAgain();
    await openForm('/capture');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Secret new note');
    await killApp(db);
    await open('/profile');
    await press('Sign out');
    if (screen.queryByRole('button', { name: 'Sign out anyway' })) await press('Sign out anyway');
    await screen.findByRole('button', { name: 'Continue with Google' });

    expect(onThePhone(db)).not.toContain('Secret');
  });

  test('is not shown to someone else who signs in, and stays for its own account when only the sign-in was lost', async () => {
    await openForm('/capture');
    await type('Title', 'Mitochondria');
    await killApp(db);

    await signInAgain({ ...user, id: 'uid-2' });
    await openForm('/capture');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('');
    await killApp(db);

    await signInAgain();
    await openForm('/capture');
    expect(screen.getByLabelText('Title')).toHaveDisplayValue('Mitochondria');
  });
});

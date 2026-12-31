import { deckSwatches } from '@memorylab/core';
import { beforeEach, describe, expect, test } from 'vitest';

import { aiMode, changeAiMode } from './aiMode';
import { changeSettings, createDocument, createNote, decks, deleteDocument, documentsToPush, settings } from './content';
import type { Database } from './database';
import {
  completeOnboarding,
  createOnboardingDecks,
  onboardingCompleted,
  onboardingMode,
  onboardingSteps,
  skipOnboarding,
} from './onboarding';
import { syncContent } from './sync';
import { contentServer, network, serverRequest, type ContentServer } from './test/contentServer';
import { openDatabase } from './test/nodeDatabase';

const user = { id: 'uid-1' };
const settingsId = `settings-${user.id}`;

let server: ContentServer;
let opened = 0;

beforeEach(() => {
  server = contentServer(user.id);
  network.offline = false;
  network.held = undefined;
});

const device = () => openDatabase(`onboarding-${++opened}.db`);

const sync = (db: Database) => syncContent(db, user.id, serverRequest(() => server));

const add = (db: Database, id: string, contentType: string, fields: Record<string, unknown> = {}) =>
  createDocument(db, { id, userId: user.id, contentType, title: id, ...fields });

describe('whether the account has completed onboarding', () => {
  test('an account with no settings hasn’t', async () => {
    const db = await device();

    expect(onboardingCompleted(db, user.id)).toBe(false);
  });

  test('an account whose settings were saved before onboarding existed hasn’t', async () => {
    server.save({ id: settingsId, contentType: 'settings', revisionNotesCount: 20, aiMode: 'copilot' });
    const db = await device();
    await sync(db);

    expect(onboardingCompleted(db, user.id)).toBe(false);
  });

  test('completing it is read back, and keeps the settings already there', async () => {
    server.save({ id: settingsId, contentType: 'settings', revisionNotesCount: 20, aiMode: 'copilot' });
    const db = await device();
    await sync(db);

    completeOnboarding(db, user.id);

    expect(onboardingCompleted(db, user.id)).toBe(true);
    expect(settings(db, user.id)).toMatchObject({ revisionNotesCount: 20, aiMode: 'copilot', onboardingCompleted: true });
  });

  test('completing it on one device reads as completed on another after their next sync', async () => {
    const phone = await device();
    const web = await device();
    await sync(phone);
    await sync(web);

    completeOnboarding(phone, user.id);
    await sync(phone);
    await sync(web);

    expect(server.get(settingsId)).toMatchObject({ onboardingCompleted: true });
    expect(onboardingCompleted(web, user.id)).toBe(true);
  });
});

describe('the steps that apply', () => {
  test('an empty account sees Welcome, the mode and What are you learning?', async () => {
    const db = await device();

    expect(onboardingSteps(db, user.id)).toEqual({ steps: ['welcome', 'mode', 'decks'], notes: 0, decks: 0 });
  });

  test('a new account after its first sync, which holds only its settings, is still empty', async () => {
    const db = await device();
    await sync(db);

    expect(settings(db, user.id)).toBeDefined();
    expect(onboardingSteps(db, user.id).steps).toEqual(['welcome', 'mode', 'decks']);
  });

  test('an account with notes sees What’s changed and the mode, with its notes and decks counted', async () => {
    server.save({ id: 'n1', title: 'One', topicId: 'd1' });
    server.save({ id: 'n2', title: 'Two' });
    server.save({ id: 'd1', contentType: 'deck', title: 'Spanish verbs' });
    const db = await device();
    await sync(db);

    expect(onboardingSteps(db, user.id)).toEqual({ steps: ['whats-new', 'mode'], notes: 2, decks: 1 });
  });

  test('an account with only decks sees Welcome and the mode', async () => {
    const db = await device();
    add(db, 'd1', 'deck');

    expect(onboardingSteps(db, user.id)).toEqual({ steps: ['welcome', 'mode'], notes: 0, decks: 1 });
  });

  test('an account with only pages sees Welcome and the mode', async () => {
    const db = await device();
    add(db, 'p1', 'page');

    expect(onboardingSteps(db, user.id).steps).toEqual(['welcome', 'mode']);
  });

  test('archived notes, decks and pages count', async () => {
    const withNote = await device();
    createNote(withNote, user.id, 'n1', { title: 'Archived', content: '', isArchived: true });
    add(withNote, 'd1', 'deck', { isArchived: true });
    const withPage = await device();
    add(withPage, 'p1', 'page', { isArchived: true });

    expect(onboardingSteps(withNote, user.id)).toEqual({ steps: ['whats-new', 'mode'], notes: 1, decks: 1 });
    expect(onboardingSteps(withPage, user.id).steps).toEqual(['welcome', 'mode']);
  });

  test('deleted notes, decks and pages don’t count', async () => {
    const db = await device();
    createNote(db, user.id, 'n1', { title: 'Gone', content: '' });
    add(db, 'd1', 'deck');
    add(db, 'p1', 'page');
    for (const id of ['n1', 'd1', 'p1']) deleteDocument(db, user.id, id);

    expect(onboardingSteps(db, user.id)).toEqual({ steps: ['welcome', 'mode', 'decks'], notes: 0, decks: 0 });
  });

  test('another account’s notes don’t count', async () => {
    const db = await device();
    createNote(db, 'uid-2', 'n1', { title: 'Theirs', content: '' });

    expect(onboardingSteps(db, user.id).steps).toEqual(['welcome', 'mode', 'decks']);
  });
});

describe('the mode the Autopilot or Copilot screen opens with', () => {
  test('is Autopilot on an account with no settings', async () => {
    const db = await device();

    expect(onboardingMode(db, user.id)).toBe('autopilot');
  });

  test('is Autopilot on an account whose settings hold no mode, which reads as Copilot elsewhere', async () => {
    server.save({ id: settingsId, contentType: 'settings', revisionNotesCount: 20 });
    const db = await device();
    await sync(db);

    expect(aiMode(db, user.id)).toBe('copilot');
    expect(onboardingMode(db, user.id)).toBe('autopilot');
  });

  test('is the mode saved, on an earlier pass or anywhere else', async () => {
    const db = await device();

    changeAiMode(db, user.id, 'copilot');

    expect(onboardingMode(db, user.id)).toBe('copilot');
    expect(onboardingCompleted(db, user.id)).toBe(false);
  });
});

describe('making decks for the subjects picked', () => {
  const subjects = ['Organic chemistry', 'Languages', 'Biology', 'Medicine', 'History', 'Law', 'Music'];
  const picked = subjects.map((subject, index) => ({ id: `deck-${index}`, subject }));

  const madeDecks = (db: Database) =>
    decks(db, user.id)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((deck) => ({ id: deck.id, title: deck.title, topicId: deck.topicId, color: deck.customization?.color }));

  test('makes one per subject, named after it, with no topic, in the deck colours in order', async () => {
    const db = await device();

    createOnboardingDecks(db, user.id, picked);

    expect(madeDecks(db)).toEqual(
      picked.map(({ id, subject }, index) => ({
        id,
        title: subject,
        topicId: null,
        color: deckSwatches[index % deckSwatches.length].hex,
      })),
    );
    expect(documentsToPush(db, user.id)).toHaveLength(picked.length);
  });

  test('sent again, makes nothing more', async () => {
    const db = await device();
    createOnboardingDecks(db, user.id, picked);
    const made = madeDecks(db);

    createOnboardingDecks(db, user.id, picked);

    expect(madeDecks(db)).toEqual(made);
  });

  test('sent again after one of its decks was deleted, doesn’t bring it back', async () => {
    const db = await device();
    createOnboardingDecks(db, user.id, picked);
    deleteDocument(db, user.id, 'deck-0');

    createOnboardingDecks(db, user.id, picked);

    expect(madeDecks(db).map((deck) => deck.id)).not.toContain('deck-0');
  });

  test('makes none with no subject picked', async () => {
    const db = await device();

    createOnboardingDecks(db, user.id, []);

    expect(decks(db, user.id)).toEqual([]);
  });
});

describe('skipping', () => {
  test('completes onboarding, saves Autopilot where no mode is saved, and makes no decks', async () => {
    server.save({ id: settingsId, contentType: 'settings', revisionNotesCount: 20 });
    const db = await device();
    await sync(db);

    skipOnboarding(db, user.id);
    await sync(db);

    expect(onboardingCompleted(db, user.id)).toBe(true);
    expect(aiMode(db, user.id)).toBe('autopilot');
    expect(decks(db, user.id)).toEqual([]);
    expect(server.get(settingsId)).toMatchObject({ revisionNotesCount: 20, aiMode: 'autopilot', onboardingCompleted: true });
  });

  test('on an account with no settings, saves them', async () => {
    server.save({ id: 'n1', title: 'From v1' });
    const db = await device();
    await sync(db);

    skipOnboarding(db, user.id);

    expect(settings(db, user.id)).toMatchObject({ id: settingsId, aiMode: 'autopilot', onboardingCompleted: true });
  });

  test('keeps Copilot where it is saved', async () => {
    const db = await device();
    changeSettings(db, user.id, { aiMode: 'copilot' });

    skipOnboarding(db, user.id);

    expect(onboardingCompleted(db, user.id)).toBe(true);
    expect(aiMode(db, user.id)).toBe('copilot');
  });
});

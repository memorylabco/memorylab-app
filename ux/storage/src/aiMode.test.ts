import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { aiMode, changeAiMode } from './aiMode';
import { allNotes, changeSettings, createNote, documentsToPush, settings } from './content';
import type { Database } from './database';
import { syncContent, type Request } from './sync';
import { contentServer, network, serverRequest, type ContentServer } from './test/contentServer';
import { openDatabase } from './test/nodeDatabase';

const user = { id: 'uid-1' };
const settingsId = `settings-${user.id}`;

let server: ContentServer;
let opened = 0;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-03-01T09:00:00.000Z'), shouldAdvanceTime: true });
  server = contentServer(user.id);
  network.offline = false;
  network.held = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

const device = () => openDatabase(`ai-mode-${++opened}.db`);

const request = serverRequest(() => server);

const sync = (db: Database, stopped?: () => boolean) => syncContent(db, user.id, request, { stopped });

describe('reading and choosing the mode', () => {
  test('an account with no settings reads as Copilot', async () => {
    const db = await device();

    expect(aiMode(db, user.id)).toBe('copilot');
  });

  test('a chosen mode is read back and reaches the server', async () => {
    const db = await device();

    changeAiMode(db, user.id, 'autopilot');
    expect(aiMode(db, user.id)).toBe('autopilot');
    changeAiMode(db, user.id, 'copilot');
    await sync(db);

    expect(aiMode(db, user.id)).toBe('copilot');
    expect(server.get(settingsId)).toMatchObject({ aiMode: 'copilot' });
  });

  test('a mode chosen on one device reads the same on another after a sync', async () => {
    server.save({ id: 'n1', title: 'Old note' });
    const phone = await device();
    const web = await device();
    await sync(phone);
    await sync(web);

    changeAiMode(phone, user.id, 'autopilot');
    await sync(phone);
    await sync(web);

    expect(aiMode(web, user.id)).toBe('autopilot');
  });

  test('choosing a mode keeps the other settings and changes no note', async () => {
    server.save({ id: 'n1', title: 'Filed by hand', deckId: 'd1', tags: ['biology'] });
    server.save({ id: settingsId, contentType: 'settings', revisionNotesCount: 15 });
    const db = await device();
    await sync(db);
    const notes = allNotes(db, user.id);

    changeAiMode(db, user.id, 'autopilot');

    expect(settings(db, user.id)).toMatchObject({ revisionNotesCount: 15, aiMode: 'autopilot' });
    expect(documentsToPush(db, user.id).map((doc) => doc.id)).toEqual([settingsId]);
    expect(allNotes(db, user.id)).toEqual(notes);
  });
});

describe('a new account', () => {
  test('one the server holds nothing of is saved as Autopilot on its first sync', async () => {
    const db = await device();

    await sync(db);

    expect(aiMode(db, user.id)).toBe('autopilot');
    expect(documentsToPush(db, user.id)).toEqual([]);
    expect(server.get(settingsId)).toMatchObject({ contentType: 'settings', aiMode: 'autopilot' });
  });

  test('notes made on the device before its first sync still leave it new', async () => {
    const db = await device();
    createNote(db, user.id, 'n1', { title: 'Made offline', content: '' });

    await sync(db);

    expect(aiMode(db, user.id)).toBe('autopilot');
  });

  test('a mode chosen on the device before its first sync is kept', async () => {
    const db = await device();
    changeAiMode(db, user.id, 'copilot');

    await sync(db);

    expect(aiMode(db, user.id)).toBe('copilot');
    expect(server.get(settingsId)).toMatchObject({ aiMode: 'copilot' });
  });

  test('a mode chosen while its first sync waits on the server is kept', async () => {
    const db = await device();
    let release = () => {};
    network.held = new Promise<void>((resolve) => {
      release = resolve;
    });

    const syncing = sync(db);
    changeAiMode(db, user.id, 'copilot');
    network.held = undefined;
    release();
    await syncing;

    expect(aiMode(db, user.id)).toBe('copilot');
    expect(server.get(settingsId)).toMatchObject({ aiMode: 'copilot' });
  });

  test('a mode chosen on another device while this one waits on the server wins over this one’s default', async () => {
    const first = await device();
    const second = await device();
    let answer = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let asking = true;
    const heldAnswer: Request = async (path, init) => {
      const reply = await request(path, init);
      if (asking && path === '/sync/pull') {
        asking = false;
        await answered;
      }
      return reply;
    };

    const syncing = syncContent(second, user.id, heldAnswer);
    await vi.waitFor(() => expect(server.pulls).toHaveLength(1));
    changeAiMode(first, user.id, 'copilot');
    await sync(first);
    vi.setSystemTime(Date.now() + 60_000);
    answer();
    await syncing;
    await sync(first);

    expect(server.get(settingsId)).toMatchObject({ aiMode: 'copilot' });
    expect(aiMode(second, user.id)).toBe('copilot');
    expect(aiMode(first, user.id)).toBe('copilot');
  });

  test('a mode chosen on a second device before its first sync wins over the first device’s default', async () => {
    const first = await device();
    const second = await device();
    changeAiMode(second, user.id, 'copilot');
    vi.setSystemTime(Date.now() + 60_000);

    await sync(first);
    await sync(second);
    await sync(first);

    expect(server.get(settingsId)).toMatchObject({ aiMode: 'copilot' });
    expect(aiMode(first, user.id)).toBe('copilot');
    expect(aiMode(second, user.id)).toBe('copilot');
  });

  test('settings changed on the device before its first sync are kept beside Autopilot', async () => {
    const db = await device();
    changeSettings(db, user.id, { forgotButton: true });

    await sync(db);

    expect(server.get(settingsId)).toMatchObject({ forgotButton: true, aiMode: 'autopilot' });
  });

  test('its second device keeps the mode chosen on the first', async () => {
    const first = await device();
    await sync(first);
    changeAiMode(first, user.id, 'copilot');
    await sync(first);

    const second = await device();
    await sync(second);

    expect(aiMode(second, user.id)).toBe('copilot');
    expect(server.get(settingsId)).toMatchObject({ aiMode: 'copilot' });
  });

  test('a first sync that fails leaves Copilot, and the next one saves Autopilot', async () => {
    const db = await device();
    network.offline = true;

    await expect(sync(db)).rejects.toThrow();
    expect(aiMode(db, user.id)).toBe('copilot');

    network.offline = false;
    await sync(db);
    expect(aiMode(db, user.id)).toBe('autopilot');
  });

  test('a first sync whose pull fails after its first page still leaves it on Autopilot', async () => {
    const db = await device();
    createNote(db, user.id, 'n1', { title: 'Made offline', content: '' });
    let failed = false;
    const failingOnce: Request = async (path, init) => {
      const resumed = path === '/sync/pull' && JSON.parse(String(init.body)).checkpoint.token !== null;
      if (resumed && !failed) {
        failed = true;
        throw new TypeError('Network request failed');
      }
      return request(path, init);
    };

    await expect(syncContent(db, user.id, failingOnce)).rejects.toThrow();
    await sync(db);

    expect(failed).toBe(true);
    expect(aiMode(db, user.id)).toBe('autopilot');
    expect(server.get(settingsId)).toMatchObject({ aiMode: 'autopilot' });
  });

  test('a first sync stopped before it finishes saves nothing', async () => {
    const db = await device();

    await sync(db, () => true);

    expect(settings(db, user.id)).toBeUndefined();
  });
});

describe('an existing account', () => {
  test('one with notes on the server stays Copilot, with no settings saved for it', async () => {
    server.save({ id: 'n1', title: 'From v1' });
    const db = await device();

    await sync(db);

    expect(aiMode(db, user.id)).toBe('copilot');
    expect(settings(db, user.id)).toBeUndefined();
    expect(server.get(settingsId)).toBeUndefined();
  });

  test('one whose settings on the server hold no mode stays Copilot', async () => {
    server.save({ id: settingsId, contentType: 'settings', revisionNotesCount: 20 });
    const db = await device();

    await sync(db);

    expect(aiMode(db, user.id)).toBe('copilot');
    expect(server.get(settingsId)).not.toHaveProperty('aiMode');
  });

  test('one whose settings another device saved, under the id this device gave its own, stays Copilot', async () => {
    server.save({ id: settingsId, contentType: 'settings', revisionNotesCount: 20 });
    const db = await device();
    changeSettings(db, user.id, { forgotButton: true });

    await sync(db);

    expect(aiMode(db, user.id)).toBe('copilot');
  });

  test('one whose only document on the server is deleted stays Copilot', async () => {
    server.save({ id: 'n1', title: 'Gone', _deleted: true });
    const db = await device();

    await sync(db);

    expect(aiMode(db, user.id)).toBe('copilot');
  });

  test('a device that has synced before never saves a mode, even once the server is empty', async () => {
    server.save({ id: 'n1', title: 'From v1' });
    const db = await device();
    await sync(db);
    server.deleteAll();

    await sync(db);

    expect(settings(db, user.id)).toBeUndefined();
  });
});

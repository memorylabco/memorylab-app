import { localDate } from '@memorylab/core';
import { documentsToPush, storePull } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { contentApiUrl } from '../auth/config';
import { fakeContentApi } from '../test/fakeContentApi';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, currentPath, openApp } from '../test/renderApp';
import { settingsApp } from './test/settingsApp';

const day = 86_400_000;

type App = ReturnType<typeof settingsApp>;
type Opened = ReturnType<App['open']>;
type User = ReturnType<typeof userEvent.setup>;

const combobox = (name: string) => screen.getByRole('combobox', { name });
const toggle = (name: string) => screen.getByRole('switch', { name });

const settingsDialog = () => screen.findByRole('dialog', { name: 'Settings' });

async function revisionTab() {
  await screen.findByRole('tabpanel', { name: 'Revision' });
  // The settings stay disabled until the settings document is read.
  await waitFor(() => expect(toggle('Forgot button')).toBeEnabled());
}

async function choose(user: User, name: string, option: string) {
  await user.click(combobox(name));
  await user.click(await screen.findByRole('option', { name: option }));
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
}

/** The settings documents the next push sends to the server. */
const settingsToPush = (app: App) =>
  documentsToPush(app.db, app.userId).filter((doc) => doc.contentType === 'settings');

/** A note reviewed `days` ago under ASRS with a gap of `days`, due now. */
const reviewedEvery = (days: number) => ({
  easeFactor: 2.5,
  interval: days,
  repetitions: 4,
  lastReviewDate: new Date(Date.now() - days * day).toISOString(),
  nextReviewDate: new Date(Date.now() - 60_000).toISOString(),
});

/** The local days from the review to the note's next one, as stored. */
function daysStored(reviewData: { nextReviewDate: string; lastReviewDate: string }) {
  const localDay = (iso: string) => Date.parse(localDate(new Date(iso))) / day;
  return localDay(reviewData.nextReviewDate) - localDay(reviewData.lastReviewDate);
}

/** Revises the note from the app's revision screen, rating it Easy, and returns the gap that gave it. */
async function easyGap(app: App, opened: Opened, user: User, noteId: string) {
  await act(() => opened.router.navigate(`/revision/session?notes=${noteId}`));
  await user.click(await screen.findByRole('button', { name: /^Show answer/ }));
  await user.click(screen.getByRole('button', { name: /^Easy\b/ }));
  await screen.findByRole('heading', { name: 'Session complete' });
  return daysStored(app.stored(noteId)!.reviewData);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('the settings document', () => {
  it('shows the settings the phone saved', async () => {
    const app = settingsApp();
    app.settings({ revisionNotesCount: 20, targetRecall: 0.85, longestGapDays: 730, forgotButton: true });
    app.open('/settings?tab=revision');

    await revisionTab();
    await waitFor(() => expect(combobox('Notes per session')).toHaveTextContent('20'));
    expect(combobox('Target recall')).toHaveTextContent('85%');
    expect(combobox('Longest gap')).toHaveTextContent('2 years');
    expect(toggle('Forgot button')).toHaveAttribute('aria-checked', 'true');
  });

  it('shows a notes-per-session the phone offers but Settings doesn’t', async () => {
    const app = settingsApp();
    app.settings({ revisionNotesCount: 15 });
    app.open('/settings?tab=revision');

    await revisionTab();
    await waitFor(() => expect(combobox('Notes per session')).toHaveTextContent('15'));
  });

  it.each([
    ['nothing', {}, '10', ['10', '20', '30', 'All due']],
    ['All due', { revisionNotesCount: 0 }, 'All due', ['10', '20', '30', 'All due']],
    ['the phone’s 15', { revisionNotesCount: 15 }, '15', ['10', '15', '20', '30', 'All due']],
  ])('offers All due after every number of notes per session, with %s saved', async (_saved, settings, chosen, offered) => {
    const user = userEvent.setup();
    const app = settingsApp();
    app.settings(settings);
    app.open('/settings?tab=revision');
    await revisionTab();
    await waitFor(() => expect(combobox('Notes per session')).toHaveTextContent(chosen));

    await user.click(combobox('Notes per session'));

    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(offered);
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent(chosen);
  });

  it('shows the defaults with no settings document, with the email reminder off and no time to pick', async () => {
    const app = settingsApp();
    app.open('/settings?tab=revision');

    await revisionTab();
    await waitFor(() => expect(combobox('Notes per session')).toHaveTextContent('10'));
    expect(combobox('Target recall')).toHaveTextContent('90%');
    expect(combobox('Longest gap')).toHaveTextContent('1 year');
    expect(toggle('Forgot button')).toHaveAttribute('aria-checked', 'false');
    expect(toggle('Email me when notes are due')).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('combobox', { name: 'Send it at' })).not.toBeInTheDocument();
  });

  it('saves each change to the phone’s document, in the fields the phone reads, leaving the Hard multiplier as it was', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    app.settings({ hardIntervalMultiplier: 0.7 });
    app.open('/settings?tab=revision');
    await revisionTab();

    await choose(user, 'Notes per session', '20');
    await choose(user, 'Target recall', '80%');
    await choose(user, 'Longest gap', 'No limit');
    await user.click(toggle('Forgot button'));

    await waitFor(() => expect(app.stored(`settings-${app.userId}`)).toMatchObject({ forgotButton: true }));
    expect(app.stored(`settings-${app.userId}`)).toMatchObject({
      contentType: 'settings',
      revisionNotesCount: 20,
      targetRecall: 0.8,
      longestGapDays: 36500,
      forgotButton: true,
      hardIntervalMultiplier: 0.7,
    });
    expect(settingsToPush(app).map((doc) => doc.id)).toEqual([`settings-${app.userId}`]);
  });

  it('with no settings document, creates the one with the id the phone gives it, and no other', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    app.open('/settings?tab=revision');
    await revisionTab();

    await choose(user, 'Target recall', '95%');
    await user.click(toggle('Forgot button'));

    await waitFor(() => expect(settingsToPush(app)).toHaveLength(1));
    await waitFor(() => expect(settingsToPush(app)[0]).toMatchObject({ forgotButton: true }));
    expect(settingsToPush(app)[0]).toMatchObject({ id: `settings-${app.userId}`, targetRecall: 0.95 });
  });

  it('changes the settings document an older web app created, adding none', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    const older = { id: 'v1-random-id', userId: app.userId, contentType: 'settings', createdAt: 1, updatedAt: 1, _deleted: false, revisionNotesCount: 30 };
    storePull(app.db, app.userId, [older], { token: 't1' });
    app.open('/settings?tab=revision');
    await revisionTab();
    await waitFor(() => expect(combobox('Notes per session')).toHaveTextContent('30'));

    await choose(user, 'Notes per session', '10');

    await waitFor(() => expect(settingsToPush(app)).toHaveLength(1));
    expect(settingsToPush(app)[0]).toMatchObject({ id: 'v1-random-id', revisionNotesCount: 10 });
  });
});

describe('a change applies to Revise', () => {
  it('a lower target recall gives the next rating a longer gap', async () => {
    const user = userEvent.setup();
    const before = settingsApp();
    const unchanged = before.note({ reviewData: reviewedEvery(6) });
    const first = before.open('/');
    const atNinety = await easyGap(before, first, user, unchanged);
    first.unmount();

    const app = settingsApp();
    const id = app.note({ reviewData: reviewedEvery(6) });
    const opened = app.open('/settings?tab=revision');
    await revisionTab();
    await choose(user, 'Target recall', '80%');

    expect(await easyGap(app, opened, user, id)).toBeGreaterThan(atNinety);
  });

  it('a longer longest gap lets the next rating go past a year', async () => {
    const user = userEvent.setup();
    const before = settingsApp();
    const unchanged = before.note({ reviewData: reviewedEvery(300) });
    const first = before.open('/');
    expect(await easyGap(before, first, user, unchanged)).toBe(365);
    first.unmount();

    const app = settingsApp();
    const id = app.note({ reviewData: reviewedEvery(300) });
    const opened = app.open('/settings?tab=revision');
    await revisionTab();
    await choose(user, 'Longest gap', 'No limit');

    expect(await easyGap(app, opened, user, id)).toBeGreaterThan(365);
  });

  it('notes per session sets the next session’s size', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    const ids = Array.from({ length: 25 }, (_, n) => app.note({ title: `Note ${n}` }));
    const opened = app.open('/settings?tab=revision');
    await revisionTab();
    await choose(user, 'Notes per session', '20');

    await act(() => opened.router.navigate(`/revision/session?notes=${ids.join(',')}`));

    expect(await screen.findByText(/^\d+ of \d+$/)).toHaveTextContent('1 of 20');
  });

  it('All due saves 0, and the next session holds every note due in the decks picked', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    const deck = app.deck('Spanish verbs');
    for (let n = 0; n < 35; n++) app.note({ title: `Verb ${n}`, topicId: deck });
    app.note({ title: 'In no deck' });
    const opened = app.open('/settings?tab=revision');
    await revisionTab();

    await choose(user, 'Notes per session', 'All due');

    await waitFor(() => expect(app.stored(`settings-${app.userId}`)).toMatchObject({ revisionNotesCount: 0 }));
    expect(combobox('Notes per session')).toHaveTextContent('All due');
    await act(() => opened.router.navigate(`/revision?deck=${deck}`));
    const picker = await screen.findByRole('dialog', { name: 'Start revision' });
    expect(within(picker).getByRole('status')).toHaveTextContent('35 notes');
    await user.click(within(picker).getByRole('button', { name: /^Start/ }));
    expect(await screen.findByText(/^\d+ of \d+$/)).toHaveTextContent('1 of 35');
  });
});

describe('the email reminder', () => {
  // Tests run in Australia/Sydney: 11 hours ahead of UTC in its summer, 10 in its winter.
  const summer = new Date('2026-11-28T00:00:00Z');
  const winter = new Date('2026-07-15T00:00:00Z');

  it('turns on at 8:00 am in this device’s time zone, stored as the content API reads it', async () => {
    vi.useFakeTimers({ now: summer, toFake: ['Date'] });
    const user = userEvent.setup();
    const app = settingsApp();
    app.open('/settings?tab=revision');
    await revisionTab();

    await user.click(toggle('Email me when notes are due'));

    await waitFor(() => expect(app.stored(`settings-${app.userId}`)).toMatchObject({ reminderEnabled: true }));
    expect(app.stored(`settings-${app.userId}`)).toMatchObject({
      reminderTime: '08:00',
      timezone: 'Australia/Sydney',
      reminderUtcTime: '21:00:00',
    });
    await waitFor(() => expect(combobox('Send it at')).toHaveTextContent('8:00 am'));
  });

  it('sends it at the time picked, by this device’s offset from UTC today', async () => {
    vi.useFakeTimers({ now: winter, toFake: ['Date'] });
    const user = userEvent.setup();
    const app = settingsApp();
    app.settings({ reminderEnabled: true, reminderTime: '08:00', timezone: 'Australia/Sydney', reminderUtcTime: '22:00:00' });
    app.open('/settings?tab=revision');
    await revisionTab();

    await choose(user, 'Send it at', '6:00 pm');

    await waitFor(() => expect(app.stored(`settings-${app.userId}`)).toMatchObject({ reminderTime: '18:00' }));
    expect(app.stored(`settings-${app.userId}`)).toMatchObject({
      reminderEnabled: true,
      timezone: 'Australia/Sydney',
      reminderUtcTime: '08:00:00',
    });
  });

  it('shows a time set in another time zone at the time it reaches this device', async () => {
    vi.useFakeTimers({ now: summer, toFake: ['Date'] });
    const app = settingsApp();
    app.settings({ reminderEnabled: true, reminderTime: '08:00', timezone: 'Europe/London', reminderUtcTime: '08:00:00' });
    app.open('/settings?tab=revision');
    await revisionTab();

    await waitFor(() => expect(combobox('Send it at')).toHaveTextContent('7:00 pm'));
  });

  it.each([
    ['winter', winter, '21:00:00'],
    ['summer', summer, '22:00:00'],
  ])('shows a time set on the other side of a daylight saving change at the time picked, in %s', async (_, now, savedUtcTime) => {
    vi.useFakeTimers({ now, toFake: ['Date'] });
    const app = settingsApp();
    app.settings({ reminderEnabled: true, reminderTime: '08:00', timezone: 'Australia/Sydney', reminderUtcTime: savedUtcTime });
    app.open('/settings?tab=revision');
    await revisionTab();

    await waitFor(() => expect(combobox('Send it at')).toHaveTextContent('8:00 am'));
  });

  it('shows a time set in another time zone before its daylight saving change at the time it reaches this device', async () => {
    vi.useFakeTimers({ now: summer, toFake: ['Date'] });
    const app = settingsApp();
    // 8:00 am in London's summer, an hour ahead of UTC.
    app.settings({ reminderEnabled: true, reminderTime: '08:00', timezone: 'Europe/London', reminderUtcTime: '07:00:00' });
    app.open('/settings?tab=revision');
    await revisionTab();

    await waitFor(() => expect(combobox('Send it at')).toHaveTextContent('7:00 pm'));
  });

  // 2:30 am is skipped in Sydney on the day daylight saving starts, and 1:30 am repeated in New York on the day it ends.
  it.each([
    ['starts', new Date('2026-10-04T00:00:00Z'), 'Australia/Sydney', '02:30', '15:30:00', '3:00 am'],
    ['ends', new Date('2026-11-01T12:00:00Z'), 'America/New_York', '01:30', '05:30:00', '5:00 pm'],
  ])(
    'shows a time a change skips or repeats at the hour the email is sent, on the day daylight saving %s',
    async (_, now, timezone, reminderTime, reminderUtcTime, shown) => {
      vi.useFakeTimers({ now, toFake: ['Date'] });
      const app = settingsApp();
      app.settings({ reminderEnabled: true, reminderTime, timezone, reminderUtcTime });
      app.open('/settings?tab=revision');
      await revisionTab();

      await waitFor(() => expect(combobox('Send it at')).toHaveTextContent(shown));
    },
  );

  it.each([
    ['a time zone this device doesn’t know', { reminderTime: '08:00', timezone: 'Not/A_Zone' }],
    ['no time zone', { reminderTime: '08:00' }],
    ['no local time', { timezone: 'Australia/Sydney' }],
    ['a local time with more after it', { reminderTime: '08:00garbage', timezone: 'Australia/Sydney' }],
    ['a local time out of range', { reminderTime: '08:99', timezone: 'Australia/Sydney' }],
  ])('shows the saved UTC hour with %s', async (_, fields) => {
    vi.useFakeTimers({ now: winter, toFake: ['Date'] });
    const app = settingsApp();
    app.settings({ reminderEnabled: true, reminderUtcTime: '21:00:00', ...fields });
    app.open('/settings?tab=revision');
    await revisionTab();

    await waitFor(() => expect(combobox('Send it at')).toHaveTextContent('7:00 am'));
  });

  describe('in a time zone half an hour off UTC', () => {
    const zone = process.env.TZ;
    afterEach(() => {
      process.env.TZ = zone;
    });

    it('offers the times on the half hour that the content API’s hourly job sends at', async () => {
      process.env.TZ = 'Asia/Kolkata';
      vi.useFakeTimers({ now: summer, toFake: ['Date'] });
      const user = userEvent.setup();
      const app = settingsApp();
      app.settings({ reminderEnabled: true, reminderTime: '08:30', timezone: 'Asia/Kolkata', reminderUtcTime: '03:00:00' });
      app.open('/settings?tab=revision');
      await revisionTab();
      await waitFor(() => expect(combobox('Send it at')).toHaveTextContent('8:30 am'));

      await user.click(combobox('Send it at'));
      const offered = (await screen.findAllByRole('option')).map((option) => option.textContent);
      expect(offered).not.toContain('8:00 am');
      await user.click(screen.getByRole('option', { name: '6:30 pm' }));

      await waitFor(() => expect(app.stored(`settings-${app.userId}`)).toMatchObject({ reminderTime: '18:30' }));
      expect(app.stored(`settings-${app.userId}`)).toMatchObject({ reminderUtcTime: '13:00:00' });
    });

    it('shows a saved time between two hours at the hour the email is sent', async () => {
      process.env.TZ = 'Asia/Kolkata';
      vi.useFakeTimers({ now: summer, toFake: ['Date'] });
      const app = settingsApp();
      app.settings({ reminderEnabled: true, reminderTime: '08:00', timezone: 'Asia/Kolkata', reminderUtcTime: '02:30:00' });
      app.open('/settings?tab=revision');
      await revisionTab();

      await waitFor(() => expect(combobox('Send it at')).toHaveTextContent('7:30 am'));
    });
  });

  it('turns off without forgetting the time', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    app.settings({ reminderEnabled: true, reminderTime: '18:00', timezone: 'Australia/Sydney', reminderUtcTime: '07:00:00' });
    app.open('/settings?tab=revision');
    await revisionTab();
    await waitFor(() => expect(toggle('Email me when notes are due')).toHaveAttribute('aria-checked', 'true'));

    await user.click(toggle('Email me when notes are due'));

    await waitFor(() => expect(app.stored(`settings-${app.userId}`)).toMatchObject({ reminderEnabled: false }));
    expect(app.stored(`settings-${app.userId}`)).toMatchObject({ reminderTime: '18:00', reminderUtcTime: '07:00:00' });
    await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Send it at' })).not.toBeInTheDocument());
  });
});

describe('each setting', () => {
  it('is described to assistive technology by the text under its name', async () => {
    const app = settingsApp();
    app.settings({ reminderEnabled: true });
    app.open('/settings?tab=revision');
    await revisionTab();

    await waitFor(() => expect(combobox('Send it at')).toHaveAccessibleDescription('In your time zone, taken from this device.'));
    expect(combobox('Notes per session')).toHaveAccessibleDescription('The rest wait for your next session.');
    expect(combobox('Target recall')).toHaveAccessibleDescription('Higher means more reviews and fewer forgotten notes.');
    expect(combobox('Longest gap')).toHaveAccessibleDescription('The most time between two reviews of a note.');
  });
});

describe('AI for new notes', () => {
  const settingsId = (app: App) => `settings-${app.userId}`;

  async function modeGroup() {
    const group = await screen.findByRole('radiogroup', { name: 'AI for new notes' });
    await waitFor(() => expect(within(group).getByRole('radio', { name: 'Copilot' })).not.toHaveAttribute('aria-disabled', 'true'));
    return group;
  }

  it('shows Copilot for an account whose settings hold no mode', async () => {
    const app = settingsApp();
    app.settings({ revisionNotesCount: 20 });
    app.open('/settings?tab=ai');

    const group = await modeGroup();

    expect(within(group).getByRole('radio', { name: 'Copilot' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Autopilot' })).not.toBeChecked();
  });

  it('shows the mode the phone saved, saying what each one does', async () => {
    const app = settingsApp();
    app.settings({ aiMode: 'autopilot' });
    app.open('/settings?tab=ai');

    const group = await modeGroup();

    await waitFor(() => expect(within(group).getByRole('radio', { name: 'Autopilot' })).toBeChecked());
    expect(within(group).getByRole('radio', { name: 'Autopilot' })).toHaveAccessibleDescription(
      'AI files your new notes in a deck and tags them for you.',
    );
    expect(within(group).getByRole('radio', { name: 'Copilot' })).toHaveAccessibleDescription(
      'AI suggests a deck and tags for your new notes, and asks before adding them.',
    );
  });

  it('saves the choice to the settings document, keeping its other settings and changing no note', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    app.settings({ revisionNotesCount: 20 });
    const noteId = app.note({ title: 'Filed by hand', tags: ['biology'] });
    const note = app.stored(noteId);
    app.open('/settings?tab=ai');
    const group = await modeGroup();

    await user.click(within(group).getByRole('radio', { name: 'Autopilot' }));

    await waitFor(() => expect(app.stored(settingsId(app))).toMatchObject({ aiMode: 'autopilot', revisionNotesCount: 20 }));
    expect(within(group).getByRole('radio', { name: 'Autopilot' })).toBeChecked();
    expect(app.stored(noteId)).toEqual(note);

    await user.click(within(group).getByRole('radio', { name: 'Copilot' }));

    await waitFor(() => expect(app.stored(settingsId(app))).toMatchObject({ aiMode: 'copilot' }));
  });

  it('shows a mode chosen on another device once a sync brings it', async () => {
    const app = settingsApp();
    app.settings({ aiMode: 'copilot' });
    app.open('/settings?tab=ai');
    const group = await modeGroup();
    const synced = { ...app.stored(settingsId(app))!, aiMode: 'autopilot', updatedAt: Date.now() + 1000 };

    await act(() => app.storage.write('storePull', app.userId, [synced], { token: 't1' }));

    await waitFor(() => expect(within(group).getByRole('radio', { name: 'Autopilot' })).toBeChecked());
  });
});

describe('the theme', () => {
  it('switches the app to dark', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    app.open('/settings');
    await settingsDialog();

    await user.click(screen.getByRole('button', { name: 'Dark' }));

    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});

describe('Delete account', () => {
  /** The content API's delete endpoint, answering only a POST with a valid Firebase ID token. */
  function fakeDeleteEndpoint(app: App, status = 204, answered: Promise<void> = Promise.resolve()) {
    const deleted: string[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const account = app.firebase.verifyIdToken(new Headers(init.headers).get('X-USER-AUTH') ?? '');
      if (init.method !== 'POST' || String(input) !== `${contentApiUrl}/account/delete`) {
        throw new Error(`No ${init.method ?? 'GET'} ${String(input)}`);
      }
      await answered;
      if (!account) return new Response(null, { status: 401 });
      if (status === 204) deleted.push(account.email);
      return new Response(null, { status });
    });
    return deleted;
  }

  it('asks first, explaining what happens, and Keep my account deletes nothing', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    const deleted = fakeDeleteEndpoint(app);
    const opened = app.open('/settings');
    await settingsDialog();

    await user.click(screen.getByRole('button', { name: 'Delete account…' }));

    const ask = await screen.findByRole('alertdialog', { name: 'Delete your account?' });
    expect(ask).toHaveTextContent(/permanently deletes everything in Memory Lab, on every device/);
    expect(within(ask).getByRole('button', { name: 'Delete my account' })).toBeDisabled();
    await user.click(within(ask).getByRole('button', { name: 'Keep my account' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(deleted).toEqual([]);
    expect(app.firebase.signedIn).toBe('ada@example.com');
    expect(opened.path()).toBe('/settings');
  });

  it('deletes the account on the server once you say you understand, then signs out', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    const deleted = fakeDeleteEndpoint(app);
    app.note({ title: 'Mitochondria' });
    const opened = app.open('/settings');
    await settingsDialog();

    await user.click(screen.getByRole('button', { name: 'Delete account…' }));
    const ask = await screen.findByRole('alertdialog', { name: 'Delete your account?' });
    await user.click(within(ask).getByRole('checkbox', { name: 'I understand this can’t be undone.' }));
    await user.click(within(ask).getByRole('button', { name: 'Delete my account' }));

    await waitFor(() => expect(opened.path()).toBe('/login'));
    expect(deleted).toEqual(['ada@example.com']);
    expect(app.firebase.signedIn).toBeNull();
    expect(app.stored(`settings-${app.userId}`)).toBeUndefined();
  });

  it('says Deleting… until the account is gone, then says on the sign-in page that it was deleted', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    let answer = () => {};
    fakeDeleteEndpoint(app, 204, new Promise<void>((resolve) => (answer = resolve)));
    const opened = app.open('/settings');
    await settingsDialog();
    await user.click(screen.getByRole('button', { name: 'Delete account…' }));
    const ask = await screen.findByRole('alertdialog', { name: 'Delete your account?' });
    await user.click(within(ask).getByRole('checkbox', { name: 'I understand this can’t be undone.' }));

    await user.click(within(ask).getByRole('button', { name: 'Delete my account' }));

    expect(await within(ask).findByRole('button', { name: 'Deleting…' })).toBeDisabled();
    answer();
    await waitFor(() => expect(opened.path()).toBe('/login'));
    expect(await screen.findByText('Your account and everything in it was deleted.')).toBeInTheDocument();
  });

  it('stays signed in, saying so, when the server can’t delete the account', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    fakeDeleteEndpoint(app, 500);
    const opened = app.open('/settings');
    await settingsDialog();

    await user.click(screen.getByRole('button', { name: 'Delete account…' }));
    const ask = await screen.findByRole('alertdialog', { name: 'Delete your account?' });
    await user.click(within(ask).getByRole('checkbox', { name: 'I understand this can’t be undone.' }));
    await user.click(within(ask).getByRole('button', { name: 'Delete my account' }));

    expect(await within(ask).findByRole('alert')).toHaveTextContent('Couldn’t delete your account. Check your connection and try again.');
    expect(within(ask).getByRole('button', { name: 'Delete my account' })).toBeEnabled();
    expect(app.firebase.signedIn).toBe('ada@example.com');
    expect(opened.path()).toBe('/settings');
  });
});

describe('closing', () => {
  it('goes back to the screen Settings opened from', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    const opened = app.open('/notes');
    await user.click(await screen.findByRole('link', { name: 'Profile and settings' }));
    const dialog = await settingsDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(opened.path()).toBe('/notes'));
  });

  it('goes back to the screen Settings opened from when reopened with Forward', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    const opened = app.open('/notes');
    await user.click(await screen.findByRole('link', { name: 'Profile and settings' }));
    await user.click(within(await settingsDialog()).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(opened.path()).toBe('/notes'));

    await act(() => opened.router.navigate(1));
    await user.click(within(await settingsDialog()).getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(opened.path()).toBe('/notes'));
  });

  it('goes home when Settings opened from signing in', async () => {
    const user = userEvent.setup();
    const firebase = new FakeFirebase();
    fakeContentApi(firebase);
    const first = openApp('/settings', firebase);
    await user.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    const returnUrl = new URL(new URL(first.browser.left[0]!).searchParams.get('state')!);
    first.close();
    // The content API's callback sends the browser back to the state URL with a Firebase custom token.
    openApp(`${returnUrl}#customToken=${encodeURIComponent(firebase.issueCustomToken('ada@example.com'))}`, firebase);
    const dialog = await settingsDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(currentPath()).toBe('/'));
    closeApps();
  });

  it('goes home when Settings was opened at its address', async () => {
    const user = userEvent.setup();
    const app = settingsApp();
    const opened = app.open('/settings');
    const dialog = await settingsDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(opened.path()).toBe('/'));
  });
});

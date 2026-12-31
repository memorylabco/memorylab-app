import { createDocument, type Database } from '@memorylab/storage';
import { content, syncCheckpoints } from '@memorylab/storage/schema';
import { AppState, Dimensions, type AppStateStatus } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { forgetFirstSync } from './sync/firstSync';
import { acceptIdToken, contentServer, network, reportConnectivity, setOffline, user, type ContentServer } from './test/fakes';
import { act, fireEvent, renderRouter, screen, within } from './test/router';
import { signedIn } from './test/signedIn';

const second = 1000;
const minute = 60 * second;

let db: Database;
let server: ContentServer;

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(2026, 2, 3, 9) });
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  db.delete(syncCheckpoints).run();
  await signedIn();
  server = network.server = contentServer();
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const note = (id: string) => createDocument(db, { id, userId: user.id, contentType: 'note', title: id, content: '' });
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const cannotSync = () => screen.queryByRole('button', { name: 'Can’t sync. Your notes are saved on this phone.' });

async function open(initialUrl = '/') {
  await renderRouter('./src/app', { initialUrl });
  await wait(second);
}

test('syncing that fails for a minute says so on every tab but Profile, which says more, with notes saved on the phone, and stops once one works', async () => {
  network.contentApiDown = true;
  await open();
  await wait(50 * second);
  expect(cannotSync()).toBeNull();

  await wait(10 * second);

  expect(cannotSync()).toBeVisible();
  for (const tab of ['Decks', 'Revise', 'Home']) {
    await fireEvent.press(screen.getByRole('tab', { name: tab }));
    expect(cannotSync()).toBeVisible();
  }
  await fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
  expect(cannotSync()).toBeNull();
  expect(screen.getByText('Can’t sync')).toBeVisible();
  await fireEvent.press(screen.getByRole('tab', { name: 'Home' }));

  network.contentApiDown = false;
  await wait(minute);
  expect(cannotSync()).toBeNull();
});

test('pressing the message opens Profile, which says what is waiting', async () => {
  note('n1');
  note('n2');
  network.contentApiDown = true;
  await open();
  await wait(minute);

  await fireEvent.press(cannotSync()!);

  expect(screen).toHavePathname('/profile');
  const sync = within(screen.getByLabelText('Sync'));
  expect(sync.getByText('Can’t sync')).toBeVisible();
  expect(sync.getByText('2 changes are waiting, saved on this phone. Memory Lab keeps trying.')).toBeVisible();
});

test('a tablet shows the message in its sidebar', async () => {
  const get = Dimensions.get;
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation((dim) => (dim === 'window' ? { width: 1194, height: 834, scale: 2, fontScale: 1 } : get(dim)));
  network.contentApiDown = true;
  await open();
  await wait(minute);

  expect(cannotSync()).toBeVisible();
});

test('one failed sync between others that work says nothing', async () => {
  await open();
  network.contentApiDown = true;
  await wait(minute);
  network.contentApiDown = false;
  await wait(minute);
  network.contentApiDown = true;
  await wait(70 * second);

  expect(cannotSync()).toBeNull();
});

test('offline says nothing about failing, nor does the first minute back online', async () => {
  network.contentApiDown = true;
  await open();
  await wait(minute);
  expect(cannotSync()).toBeVisible();

  await act(async () => setOffline(true));
  expect(cannotSync()).toBeNull();
  await wait(5 * minute);
  expect(cannotSync()).toBeNull();

  await act(async () => setOffline(false));
  await wait(50 * second);
  expect(cannotSync()).toBeNull();
  await wait(10 * second);
  expect(cannotSync()).toBeVisible();
});

test('a report that the network is as it was neither hides the message nor puts it off', async () => {
  network.contentApiDown = true;
  await open();
  for (let reports = 0; reports < 2; reports++) {
    await wait(25 * second);
    await act(async () => reportConnectivity());
  }
  await wait(10 * second);
  expect(cannotSync()).toBeVisible();

  await act(async () => reportConnectivity());
  await wait(second);

  expect(cannotSync()).toBeVisible();
});

test('a move from Wi-Fi to mobile data starts the minute again', async () => {
  network.contentApiDown = true;
  await open();
  await wait(30 * second);
  network.transport = 'CELLULAR';
  await act(async () => reportConnectivity());

  await wait(50 * second);
  expect(cannotSync()).toBeNull();
  await wait(10 * second);
  expect(cannotSync()).toBeVisible();
});

test('a sync that fails as the app comes back is not counted from before it was left', async () => {
  let listeners: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.push(listener);
    return { remove: () => (listeners = listeners.filter((each) => each !== listener)) };
  });
  const change = (state: AppStateStatus) => act(async () => listeners.forEach((listener) => listener(state)));
  network.contentApiDown = true;
  await open();
  await change('background');
  jest.setSystemTime(Date.now() + 60 * minute);
  await change('active');

  await wait(65 * second);
  expect(cannotSync()).toBeNull();
  await wait(65 * second);
  expect(cannotSync()).toBeVisible();
});

test('Profile says everything is synced once it is, and counts what is waiting until then', async () => {
  note('n1');
  let release = () => {};
  network.held = new Promise<void>((resolve) => (release = resolve));
  await open('/profile');
  const sync = within(screen.getByLabelText('Sync'));
  expect(sync.getByText('Syncing…')).toBeVisible();
  expect(sync.getByText('1 change is waiting.')).toBeVisible();

  network.held = undefined;
  await act(async () => release());
  await wait(second);

  expect(server.get('n1')).toBeDefined();
  expect(sync.getByText('Synced')).toBeVisible();
  expect(sync.getByText('Everything on this phone is synced.')).toBeVisible();
});

test('Profile says the phone is offline, with what is waiting', async () => {
  await open('/profile');
  await act(async () => setOffline(true));
  const sync = within(screen.getByLabelText('Sync'));
  expect(sync.getByText('Offline')).toBeVisible();
  expect(sync.getByText('Nothing is waiting to sync.')).toBeVisible();

  await fireEvent.press(screen.getByRole('switch', { name: 'Forgot button' }));

  expect(sync.getByText('1 change is waiting, saved on this phone. It syncs once you’re back online.')).toBeVisible();
});

test('Profile says what failing means with nothing waiting', async () => {
  await open('/profile');
  network.contentApiDown = true;
  await wait(2 * minute);

  const sync = within(screen.getByLabelText('Sync'));
  expect(sync.getByText('Can’t sync')).toBeVisible();
  expect(sync.getByText('Changes from your other devices aren’t arriving. Memory Lab keeps trying.')).toBeVisible();
});

test('a first sync that keeps failing says so', async () => {
  forgetFirstSync(db, user.id);
  network.contentApiDown = true;
  await open();
  expect(screen.getByRole('header', { name: 'Getting your notes' })).toBeVisible();

  await wait(minute);

  expect(screen.getByRole('header', { name: 'Can’t get your notes yet' })).toBeVisible();
  expect(screen.getByText('Memory Lab keeps trying, and opens once everything has arrived.')).toBeVisible();
});

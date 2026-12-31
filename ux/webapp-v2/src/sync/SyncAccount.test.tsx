import { act, render } from '@testing-library/react';
import { expect, test } from 'vitest';

import { AuthProvider } from '../auth/AuthProvider';
import { writeDraft } from '../notes/drafts';
import type { Account, Storage } from '../storage/storage';
import { StorageProvider } from '../storage/StorageProvider';
import { FakeFirebase } from '../test/fakeFirebase';
import { testAuthServices } from '../test/renderApp';
import { SyncAccount } from './SyncAccount';

// The worker that syncs can't run under jsdom; this stands in for the storage that starts it.
function storageStandIn(signedOut: string[]) {
  const synced = { account: undefined as Account | null | undefined, kept: [] as string[] };
  const storage = {
    read: async (name: string) => (name === 'signedOutAccounts' ? signedOut : undefined),
    setAccount: (account: Account | null) => {
      synced.account = account;
      synced.kept = Object.keys(localStorage);
    },
  } as unknown as Storage;
  return { storage, synced };
}

function renderSyncAccount(firebase: FakeFirebase, signedOut: string[] = []) {
  const { storage, synced } = storageStandIn(signedOut);
  render(
    <StorageProvider storage={storage}>
      <AuthProvider services={testAuthServices(firebase)}>
        <SyncAccount />
      </AuthProvider>
    </StorageProvider>,
  );
  return synced;
}

test("syncs the signed-in user's content with ID tokens Firebase issues for them", async () => {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });

  const synced = renderSyncAccount(firebase);

  await expect.poll(() => synced.account).toBeTruthy();
  const token = await synced.account!.idToken();
  expect(firebase.verifyIdToken(token)).toEqual({ id: synced.account!.id, email: 'ada@example.com' });
});

test('clears what an account left when it signed out before storage takes its writes again', async () => {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let userId = '';
  firebase.onUserChanged((user) => (userId = user!.id))();
  writeDraft(userId, 'n1', { editor: 'e', revision: 1, text: { title: 'Discarded', content: '' }, bases: [], mayCreate: true });
  writeDraft('someone-else', 'n1', { editor: 'e', revision: 1, text: { title: 'Kept', content: '' }, bases: [], mayCreate: true });

  const synced = renderSyncAccount(firebase, [userId]);

  await expect.poll(() => synced.account).toBeTruthy();
  expect(synced.kept).toEqual([expect.stringContaining('someone-else')]);
  localStorage.clear();
});

test('stops syncing when the user signs out', async () => {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
  const synced = renderSyncAccount(firebase);
  await expect.poll(() => synced.account).toBeTruthy();

  await act(() => firebase.signOut());

  expect(synced.account).toBeNull();
});

import { act, render } from '@testing-library/react';
import { expect, test } from 'vitest';

import { AuthProvider } from '../auth/AuthProvider';
import type { Account, Storage } from '../storage/storage';
import { StorageProvider } from '../storage/StorageProvider';
import { FakeFirebase } from '../test/fakeFirebase';
import { testAuthServices } from '../test/renderApp';
import { SyncAccount } from './SyncAccount';

// The worker that syncs can't run under jsdom; this stands in for the storage that starts it.
function storageStandIn() {
  const synced = { account: undefined as Account | null | undefined };
  const storage = { setAccount: (account: Account | null) => (synced.account = account) } as unknown as Storage;
  return { storage, synced };
}

function renderSyncAccount(firebase: FakeFirebase) {
  const { storage, synced } = storageStandIn();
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

test('stops syncing when the user signs out', async () => {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com' });
  const synced = renderSyncAccount(firebase);
  await expect.poll(() => synced.account).toBeTruthy();

  await act(() => firebase.signOut());

  expect(synced.account).toBeNull();
});

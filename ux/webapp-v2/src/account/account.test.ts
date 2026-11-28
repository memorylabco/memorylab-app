import { expect, test } from 'vitest';

import type { SignedInUser } from '../auth/services';
import { FakeFirebase } from '../test/fakeFirebase';
import { testStorage } from '../test/testStorage';
import { sendThenSignOut } from './account';

function signedIn() {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let user: SignedInUser | null = null;
  firebase.onUserChanged((next) => (user = next));
  return { firebase, user: user! };
}

test('"Send them, then sign out" fails, still signed in, when storage cannot be read', async () => {
  const { firebase, user } = signedIn();
  const { storage, refuseReads } = testStorage();
  refuseReads('This browser keeps no lasting storage');

  await expect(sendThenSignOut({ storage, user, firebase, contentApiUrl: 'https://content.example' })).rejects.toThrow(
    'This browser keeps no lasting storage',
  );
  expect(firebase.signedIn).toBe('ada@example.com');
});

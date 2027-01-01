import { textHash } from '@memorylab/storage';
import { expect, test } from 'vitest';

import type { SignedInUser } from '../auth/services';
import { FakeFirebase } from '../test/fakeFirebase';
import { testStorage } from '../test/testStorage';
import { readSuggestions, saveSuggestion } from '../suggestions/cache';
import { sendThenSignOut, signOut } from './account';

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

test("signing out leaves no deck suggestion cached for the user, and keeps another user's", async () => {
  localStorage.clear();
  const { firebase, user } = signedIn();
  const { storage } = testStorage();
  const hash = textHash({ title: 'ATP yield', content: 'Roughly 30 ATP.' });
  saveSuggestion(user.id, 'n1', { hash, deckId: 'cells' }, new Set(['n1']));
  saveSuggestion('someone-else', 'n1', { hash, deckId: 'spanish' }, new Set(['n1']));

  await signOut({ storage, user, firebase, contentApiUrl: 'https://content.example' });

  expect(readSuggestions(user.id)).toEqual({});
  expect(readSuggestions('someone-else').n1?.deckId).toBe('spanish');
});

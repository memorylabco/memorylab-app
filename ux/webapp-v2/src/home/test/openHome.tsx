import { createDocument } from '@memorylab/storage';
import { screen } from '@testing-library/react';

import { FakeFirebase } from '../../test/fakeFirebase';
import { currentPath, openApp } from '../../test/renderApp';
import { testStorage } from '../../test/testStorage';

/** A signed-in user's database, with helpers that write the documents a test needs straight into it. */
export function homeDatabase() {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let userId = '';
  firebase.onUserChanged((user) => (userId = user!.id))();
  const { db, storage, refuseReads, holdReads } = testStorage();

  const deck = (id: string, title: string, fields: Record<string, unknown> = {}) =>
    createDocument(db, { id, userId, contentType: 'deck', title, ...fields });
  const note = (id: string, fields: Record<string, unknown> = {}) =>
    createDocument(db, { id, userId, contentType: 'note', title: id, content: '', ...fields });

  /** Opens the signed-in app at Home, and waits for Home to show what the database holds. */
  async function openHome() {
    openApp('/', firebase, storage);
    await screen.findByRole('region', { name: 'Your notes' });
    return { path: currentPath };
  }

  return { db, userId, storage, refuseReads, holdReads, firebase, deck, note, openHome };
}

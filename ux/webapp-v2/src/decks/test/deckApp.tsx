import { createDocument, getDocument } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { render } from '@testing-library/react';
import { and, eq, sql } from 'drizzle-orm';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { AuthProvider } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/Toast';
import { routes } from '../../routes';
import { StorageProvider } from '../../storage/StorageProvider';
import { FakeFirebase } from '../../test/fakeFirebase';
import { addressOf } from '../../test/address';
import { testAuthServices } from '../../test/renderApp';
import { testStorage } from '../../test/testStorage';

/** A signed-in user's app on a real database, which a test seeds before opening it at a path. */
export function deckApp() {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let userId = '';
  firebase.onUserChanged((user) => {
    userId = user!.id;
  })();
  const storage = testStorage();
  const { db } = storage;

  const seed = (fields: Record<string, unknown> & { contentType: string }) => {
    const id = (fields.id as string | undefined) ?? crypto.randomUUID();
    createDocument(db, { userId, ...fields, id });
    return id;
  };

  const row = (id: string) =>
    db
      .select({ document: content.document, pendingPush: content.pendingPush })
      .from(content)
      .where(and(eq(content.userId, userId), eq(content.id, id)))
      .get();

  return {
    ...storage,
    firebase,
    userId,
    deck: (title: string, fields: Record<string, unknown> = {}) => seed({ contentType: 'deck', title, ...fields }),
    topic: (title: string, fields: Record<string, unknown> = {}) => seed({ contentType: 'topic', title, ...fields }),
    note: (fields: Record<string, unknown> = {}) =>
      seed({ contentType: 'note', title: 'A note', content: 'What it says.', tags: [], topicId: null, ...fields }),
    stored: (id: string) => getDocument(db, userId, id),
    /** The document as stored, deleted or not, and whether it waits to be pushed. */
    row,
    /** Every stored document of a type, deleted or not. */
    all: (contentType: string) =>
      db
        .select({ document: content.document })
        .from(content)
        .where(and(eq(content.userId, userId), eq(content.contentType, contentType)))
        .all()
        .map((found) => found.document),
    /** Marks everything as pushed, as after a sync. */
    synced: () => db.update(content).set({ pendingPush: false }).run(),
    /** Makes SQLite refuse to change this document, as a full disk would, so a write that reaches it fails part way. */
    failOn: (id: string) =>
      db.run(
        sql.raw(`create trigger "refuse_${id}" before update on content when new.id = '${id}' begin select raise(abort, 'disk I/O error'); end`),
      ),
    open(path: string) {
      const router = createMemoryRouter(routes, { initialEntries: [path] });
      const view = render(
        <StrictMode>
          <StorageProvider storage={storage.storage}>
            <ToastProvider>
              <AuthProvider services={testAuthServices(firebase)}>
                <RouterProvider router={router} />
              </AuthProvider>
            </ToastProvider>
          </StorageProvider>
        </StrictMode>,
      );
      return { ...view, router, path: () => addressOf(router.state.location) };
    },
  };
}

import { changeSettings, createDocument, getDocument } from '@memorylab/storage';
import { render } from '@testing-library/react';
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

const day = 86_400_000;

/** A signed-in user's app on a real database, which a test seeds before opening it at a path. */
export function revisionApp() {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let userId = '';
  firebase.onUserChanged((user) => {
    userId = user!.id;
  })();
  const { db, storage, hold, holdReads, refuse, refuseNext, refuseReads } = testStorage();

  const seed = (fields: Record<string, unknown> & { contentType: string }) => {
    const id = (fields.id as string | undefined) ?? crypto.randomUUID();
    createDocument(db, { userId, ...fields, id });
    return id;
  };

  return {
    firebase,
    db,
    userId,
    storage,
    hold,
    holdReads,
    refuse,
    refuseNext,
    refuseReads,
    deck: (title: string, fields: Record<string, unknown> = {}) => seed({ contentType: 'deck', title, ...fields }),
    topic: (title: string) => seed({ contentType: 'topic', title }),
    /** A note due a day ago, unless its review data says otherwise. */
    note: (fields: Record<string, unknown> = {}) =>
      seed({
        contentType: 'note',
        title: 'A note',
        content: 'What it says.',
        tags: [],
        topicId: null,
        isArchived: false,
        reviewData: { nextReviewDate: new Date(Date.now() - day).toISOString() },
        ...fields,
      }),
    settings: (changes: Record<string, unknown>) => changeSettings(db, userId, changes),
    stored: (id: string) => getDocument(db, userId, id),
    open(path: string) {
      const router = createMemoryRouter(routes, { initialEntries: [path] });
      const view = render(
        <StrictMode>
          <StorageProvider storage={storage}>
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

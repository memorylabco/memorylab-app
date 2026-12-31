import { fakeAiEndpoint } from '@memorylab/agent/test/fakeAiEndpoint';
import type { Database } from '@memorylab/storage';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, vi } from 'vitest';

import { AuthProvider } from '../../auth/AuthProvider';
import { contentApiUrl } from '../../auth/config';
import { ToastProvider } from '../../components/Toast';
import { routes } from '../../routes';
import { StorageProvider } from '../../storage/StorageProvider';
import { FakeFirebase } from '../../test/fakeFirebase';
import { testAuthServices } from '../../test/renderApp';
import { studyAiLoaded } from '../../test/studyAiLoaded';
import { testStorage } from '../../test/testStorage';

export const STREAM = '/ai/completion/stream';
export const COMPLETION = '/ai/completion';

export let ai: ReturnType<typeof fakeAiEndpoint>;

type User = ReturnType<typeof userEvent.setup>;

function signedInId(firebase: FakeFirebase): string {
  let id = '';
  firebase.onUserChanged((user) => (id = user?.id ?? ''))();
  return id;
}

/** The app at `path`, signed in, on storage `seed` fills, with the content API's completion endpoints faked as `ai`. */
export function openApp(path: string, seed: (db: Database, userId: string) => void = () => {}) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  const userId = signedInId(firebase);
  ai = fakeAiEndpoint(contentApiUrl, (token) => firebase.verifyIdToken(token)?.id === userId);
  vi.stubGlobal('fetch', ai.fetch);
  const { db, storage, hold, holdReads, refuseNext } = testStorage();
  seed(db, userId);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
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
  return { db, userId, router, storage, hold, holdReads, refuseNext };
}

export const panel = () => screen.getByRole('complementary', { name: 'Study AI' });

export async function openStudyAi(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Open Study AI' }));
  await studyAiLoaded();
  return panel();
}

export async function ask(user: User, question: string) {
  const box = within(panel()).getByRole('textbox', { name: 'Ask Study AI' });
  // The agent loads when the panel first opens, and the first load compiles LangChain.
  await waitFor(() => expect(box).toBeEnabled(), { timeout: 15_000 });
  await user.type(box, question);
  await user.click(within(panel()).getByRole('button', { name: 'Send' }));
}

export const lastSent = () => ai.sent.filter((request) => request.path === STREAM).at(-1)!;
export const lastUserMessage = () => lastSent().body.messages.filter((message) => message.role === 'user').at(-1)!.content!;

function connection(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}

export const goOffline = () => connection(false);
export const goOnline = () => connection(true);

export function selectText(element: Element, text: string) {
  const node = [...element.querySelectorAll('*'), element]
    .flatMap((el) => [...el.childNodes])
    .find((child) => child.nodeType === Node.TEXT_NODE && child.textContent!.includes(text))!;
  const start = node.textContent!.indexOf(text);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + text.length);
  act(() => {
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
}

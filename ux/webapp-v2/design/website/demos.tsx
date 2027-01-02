import { connectionGraph, rateNote, schedulingSettings, type Connection, type ContentDocument } from '@memorylab/core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AuthProvider, useAuth } from '../../src/auth/AuthProvider';
import type { AuthServices } from '../../src/auth/services';
import { ToastProvider } from '../../src/components/Toast';
import { ConnectionsGraph } from '../../src/connections/ConnectionsGraph';
import '../../src/connections/Connections.css';
import { RevisionSession } from '../../src/revision/RevisionSession';
import type { Storage } from '../../src/storage/storage';
import { StorageProvider } from '../../src/storage/StorageProvider';
import { connections, decks, notes } from './library';

const userId = 'demo';
const connectionOf = (each: (typeof connections)[number]) =>
  ({
    id: `${each.from}-${each.to}`,
    userId,
    contentType: 'connection',
    fromNoteId: each.from,
    toNoteId: each.to,
    relation: each.relation,
    reason: each.reason,
    fromQuestion: each.fromQuestion,
    toQuestion: each.toQuestion,
    madeBy: each.by,
    state: each.state ?? 'applied',
  }) as unknown as Connection;

/** v2's own graph on the example library, opened on one connection. */
export function LiveGraph({ shows, of }: { shows: string; of: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const graph = useMemo(
    () =>
      connectionGraph(
        {
          notes: notes
            .filter((note) => !note.archived && of.includes(note.deck))
            .map((note) => ({ id: note.id, title: note.title, deckId: note.deck, color: decks.find((deck) => deck.id === note.deck)?.color, unwritten: [] })),
          connections: connections.map(connectionOf),
        },
        { scope: null, search: '', orphans: false },
      ),
    [of.join()],
  );
  useEffect(() => {
    const line = [...box.current!.querySelectorAll<HTMLButtonElement>('[aria-label="Connections in the graph"] button')].find(
      (button) => button.textContent === shows,
    );
    // Choosing a line from the list focuses its details, which would scroll the page, and the board around it, there.
    const { focus } = HTMLElement.prototype;
    HTMLElement.prototype.focus = () => {};
    line?.click();
    const restore = () => (HTMLElement.prototype.focus = focus);
    const frame = requestAnimationFrame(restore);
    return () => {
      cancelAnimationFrame(frame);
      restore();
    };
  }, [shows]);
  return (
    <div ref={box} className="site-graph">
      <ConnectionsGraph graph={graph} onOpen={() => {}} />
    </div>
  );
}

// Rated Easy 17 and 14 days ago, so it's due today.
const day = 86_400_000;
const settings = schedulingSettings();
const first = rateNote(undefined, 'Easy', settings, new Date(Date.now() - 17 * day));
const reviewData = rateNote(first, 'Easy', settings, new Date(Date.now() - 14 * day));

const asDocument = (id: string) => {
  const { deck, flashcard: _flashcard, cloze: _cloze, history: _history, ...note } = notes.find((each) => each.id === id)!;
  return { ...note, userId, contentType: 'note', topicId: deck, isArchived: false, reviewData } as unknown as ContentDocument;
};

const asked = (id: string, exercise: 'recall' | 'explain' | { through: string }) => {
  if (typeof exercise === 'string') return { note: asDocument(id), exercise: { kind: exercise } };
  const connection = connectionOf(connections.find((each) => [each.from, each.to].includes(id) && [each.from, each.to].includes(exercise.through))!);
  return { note: asDocument(id), exercise: { kind: 'relate', connectionId: connection.id }, connection, neighbour: asDocument(exercise.through) };
};

const cards = [asked('krebs-cycle', { through: 'glycolysis' }), asked('working-memory', 'explain'), asked('inflation', 'recall')];

// Answers what the session reads from the example library, and keeps nothing it writes.
const answers: Record<string, (...args: never[]) => unknown> = {
  settings: () => undefined,
  decks: () => decks.map((deck) => ({ ...deck, userId, contentType: 'deck' })),
  archivedDecks: () => [],
  getDocument: (_user: string, id: string) => asDocument(id),
  cardExercises: () => cards,
  reviewDates: () => [],
};
const storage = {
  read: async (name: string, ...args: never[]) => answers[name]?.(...args),
  write: async () => undefined,
  onChange: () => () => {},
  state: () => ({}),
  onState: () => () => {},
} as unknown as Storage;

const services = {
  firebase: {
    onUserChanged(listener: (user: { id: string; email: string; idToken: () => Promise<string> }) => void) {
      listener({ id: userId, email: 'alex@example.com', idToken: async () => '' });
      return () => {};
    },
  },
} as unknown as AuthServices;

const session = `/revision/session?notes=${cards.map((card) => card.note.id).join(',')}`;

/** v2's own revision session, on three example cards. Leaving it starts it again. */
export function LiveSession() {
  const [run, setRun] = useState(0);
  const router = useMemo(
    () =>
      createMemoryRouter(
        [
          { path: '/revision/session', element: <RevisionSession /> },
          { path: '*', element: <Again onAgain={() => setRun((count) => count + 1)} /> },
        ],
        { initialEntries: [session] },
      ),
    [run],
  );
  return (
    <div className="site-session">
      <StorageProvider storage={storage}>
        <ToastProvider>
          <AuthProvider services={services}>
            <SignedIn>
              <RouterProvider key={run} router={router} />
            </SignedIn>
          </AuthProvider>
        </ToastProvider>
      </StorageProvider>
    </div>
  );
}

const SignedIn = ({ children }: { children: ReactNode }) => (useAuth().user ? children : null);

function Again({ onAgain }: { onAgain: () => void }) {
  useEffect(onAgain, []);
  return null;
}

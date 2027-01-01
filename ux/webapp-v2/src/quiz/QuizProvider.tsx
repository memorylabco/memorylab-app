import { aiClient, type Ai } from '@memorylab/agent/ai';
import { questionAgain, writeQuestions, type MissedQuestion, type QuizMaterial, type QuizQuestion, type QuizRecord, type QuizScope } from '@memorylab/agent/quiz';
import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { authorisedFetch } from '../auth/authorisedFetch';
import { contentApiUrl } from '../auth/config';
import { useToast } from '../components/Toast';
import { useStorage } from '../storage/StorageProvider';
import { textOnScreen } from '../studyAi/onScreen';
import { fetchedPart } from '../update/fetchedPart';
import { unfetched } from '../update/unfetched';

const QuizCard = fetchedPart(() => import('./QuizCard').then((module) => module.QuizCard));
const NoQuiz = fetchedPart(() => import('./QuizCard').then((module) => module.NoQuiz));

export type StartOptions = {
  /** The Study AI thread that asked for the quiz, which keeps its result. */
  threadId?: string;
  /** Settles once the run that asked for the quiz has ended; the result is saved in its thread after that. */
  after?: Promise<unknown>;
  /** Opens no card when there is nothing to quiz on, and rejects when the notes can't be read, for a caller that says so itself. */
  quiet?: boolean;
};

type Quiz = {
  /** Opens a quiz on the scope, and resolves to its title, or to null when the scope holds nothing to ask about. */
  start(scope: QuizScope, options?: StartOptions): Promise<string | null>;
  /** Opens a quiz on one question of a finished quiz, whose thread keeps the result. */
  askAgain(record: QuizRecord, question: MissedQuestion, threadId: string): Promise<void>;
};

/** A quiz the card shows. Its questions are asked for as it opens, not by the card, which can mount twice. */
export type OpenQuiz = {
  key: string;
  scope: QuizScope;
  material: QuizMaterial;
  threadId?: string;
  after?: Promise<unknown>;
  questions: Promise<QuizQuestion[]>;
  ai: Ai;
  /** Starts another quiz like it. */
  again: () => void;
};

const QuizContext = createContext<Quiz | null>(null);

/** Starts quizzes, or null outside the frame, where none can start. */
export const useQuiz = () => useContext(QuizContext);

/** The scope that reads the note or page a question came from, or what its quiz was on when it came from neither. */
const sourceScope = ({ again: { source } }: MissedQuestion, scope: QuizScope): QuizScope =>
  source.kind === 'note' ? { kind: 'note', noteId: source.id } : source.kind === 'page' ? { kind: 'page', pageId: source.id } : scope;

const shownId = (scope: QuizScope) =>
  scope.kind === 'note'
    ? scope.noteId
    : scope.kind === 'page'
      ? scope.pageId
      : scope.kind === 'selection'
        ? scope.sourceId
        : undefined;

/** Runs one quiz at a time, in a card over the page. `onOpenThread` opens Study AI on a quiz's thread. */
export function QuizProvider({ children, onOpenThread }: { children: ReactNode; onOpenThread: (threadId: string) => void }) {
  const storage = useStorage();
  const toast = useToast();
  const { user } = useAuth();
  const [open, setOpen] = useState<OpenQuiz | null>(null);
  // A start that opened no quiz: on nothing to ask about, or on notes that couldn't be read.
  const [unopened, setUnopened] = useState<{ failed: boolean; again: () => void } | null>(null);
  const latest = useRef(0);
  const closeNotLoaded = useRef<(() => void) | null>(null);

  const quiz = useMemo<Quiz>(() => {
    const begin = () => {
      closeNotLoaded.current?.();
      return ++latest.current;
    };
    const read = (userId: string, scope: QuizScope) => {
      const id = shownId(scope);
      const onScreen = id ? textOnScreen(id) : undefined;
      return storage.read('quizMaterial', userId, scope, onScreen && id ? [{ id, ...onScreen }] : []);
    };
    return {
      async start(scope, options = {}) {
        if (!user) return null;
        const ticket = begin();
        const again = () => void this.start(scope);
        let material: QuizMaterial | null;
        try {
          material = await read(user.id, scope);
        } catch (error) {
          if (options.quiet) throw error;
          if (ticket === latest.current) setUnopened({ failed: true, again });
          return null;
        }
        if (ticket !== latest.current) return null;
        if (!material) {
          if (!options.quiet) setUnopened({ failed: false, again });
          return null;
        }
        setUnopened(null);
        const ai = aiClient(authorisedFetch(contentApiUrl, user.idToken));
        const questions = writeQuestions(ai, material);
        // The card reports a failure; this keeps it from being unhandled before the card has mounted.
        questions.catch(() => {});
        setOpen({
          key: crypto.randomUUID(),
          scope,
          material,
          questions,
          ai,
          again,
          ...(options.threadId ? { threadId: options.threadId } : {}),
          ...(options.after ? { after: options.after } : {}),
        });
        return material.title;
      },
      async askAgain(record, missed, threadId) {
        if (!user) return;
        const ticket = begin();
        const again = () => void this.askAgain(record, missed, threadId);
        let material: QuizMaterial | null;
        try {
          material = await read(user.id, sourceScope(missed, record.scope));
        } catch {
          if (ticket === latest.current) setUnopened({ failed: true, again });
          return;
        }
        if (ticket !== latest.current) return;
        // A note since deleted or emptied leaves the answer the quiz kept to mark against.
        const question = questionAgain(missed, material?.items.find((item) => item.id === missed.again.source.id)?.content ?? '');
        setUnopened(null);
        setOpen({
          key: crypto.randomUUID(),
          scope: record.scope,
          material: { title: record.title, from: 'one question', count: 1, items: [question.source], others: [] },
          questions: Promise.resolve([question]),
          ai: aiClient(authorisedFetch(contentApiUrl, user.idToken)),
          again,
          threadId,
        });
      },
    };
  }, [storage, user]);

  // Where a new release took the card away, the notice over the app says so.
  const notFetched = () => {
    setUnopened(null);
    setOpen(null);
    const ticket = latest.current;
    void unfetched().then((replaced) => {
      if (replaced || ticket !== latest.current) return;
      const shown = toast.show({ title: 'The quiz couldn’t load. Check your connection and try again.' });
      closeNotLoaded.current = () => toast.close(shown);
    });
  };

  return (
    <QuizContext.Provider value={quiz}>
      {children}
      {unopened && (
        <NoQuiz failed={unopened.failed} onClose={() => setUnopened(null)} onAgain={unopened.again} onUnfetched={notFetched} />
      )}
      {open && user && (
        <QuizCard
          key={open.key}
          onUnfetched={notFetched}
          quiz={open}
          userId={user.id}
          idToken={user.idToken}
          onClose={() => setOpen(null)}
          onAgain={open.again}
          onRetry={() =>
            void quiz.start(open.scope, {
              ...(open.threadId ? { threadId: open.threadId } : {}),
              ...(open.after ? { after: open.after } : {}),
            })
          }
          onAskWhy={(threadId) => {
            setOpen(null);
            onOpenThread(threadId);
          }}
        />
      )}
    </QuizContext.Provider>
  );
}

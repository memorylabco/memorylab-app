import { aiClient, type Ai } from '@memorylab/agent/ai';
import { writeQuestions, type QuizMaterial, type QuizQuestion, type QuizScope } from '@memorylab/agent/quiz';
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
};

const QuizContext = createContext<Quiz | null>(null);

/** Starts quizzes, or null outside the frame, where none can start. */
export const useQuiz = () => useContext(QuizContext);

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
  const [unopened, setUnopened] = useState<{ scope: QuizScope; failed: boolean } | null>(null);
  const latest = useRef(0);
  const closeNotLoaded = useRef<(() => void) | null>(null);

  const quiz = useMemo<Quiz>(
    () => ({
      async start(scope, options = {}) {
        if (!user) return null;
        const ticket = ++latest.current;
        closeNotLoaded.current?.();
        const id = shownId(scope);
        const onScreen = id ? textOnScreen(id) : undefined;
        let material: QuizMaterial | null;
        try {
          material = await storage.read('quizMaterial', user.id, scope, onScreen && id ? [{ id, ...onScreen }] : []);
        } catch (error) {
          if (options.quiet) throw error;
          if (ticket === latest.current) setUnopened({ scope, failed: true });
          return null;
        }
        if (ticket !== latest.current) return null;
        if (!material) {
          if (!options.quiet) setUnopened({ scope, failed: false });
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
          ...(options.threadId ? { threadId: options.threadId } : {}),
          ...(options.after ? { after: options.after } : {}),
        });
        return material.title;
      },
    }),
    [storage, user],
  );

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
        <NoQuiz failed={unopened.failed} onClose={() => setUnopened(null)} onAgain={() => void quiz.start(unopened.scope)} onUnfetched={notFetched} />
      )}
      {open && user && (
        <QuizCard
          key={open.key}
          onUnfetched={notFetched}
          quiz={open}
          userId={user.id}
          idToken={user.idToken}
          onClose={() => setOpen(null)}
          onAgain={() => void quiz.start(open.scope)}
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

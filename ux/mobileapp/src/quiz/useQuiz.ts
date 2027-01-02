import { aiClient } from '@memorylab/agent/ai';
import {
  answersToLose,
  countedRight,
  formatOf,
  markAnswer,
  NO_ANSWER,
  quizRecord,
  quizThread,
  skipped,
  withMark,
  withPick,
  writeQuestions,
  type QuizAnswer,
  type QuizMaterial,
  type QuizMode,
  type QuizQuestion,
  type QuizScope,
} from '@memorylab/agent/quiz';
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';

import { useAiFetch } from '@/ai/useAi';
import { useAuth } from '@/auth/AuthProvider';
import { runEnd } from '@/studyAi/runs';

/** A quiz on the material: its questions asked for once it opens, its answers, and its result saved when it ends, in `threadId` if given. */
export function useQuiz(scope: QuizScope, material: QuizMaterial, threadId: string | undefined) {
  const { user } = useAuth();
  const aiFetch = useAiFetch();
  const send = useRef(aiFetch);
  const [ai] = useState(() => aiClient((path, init) => send.current(path, init)));
  const [asks, setAsks] = useState(0);
  const [questions, setQuestions] = useState<QuizQuestion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<QuizMode>('mixed');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<QuizAnswer[]>([]);
  // The words dictated to this question and not settled yet.
  const [heard, setHeard] = useState('');
  const [finished, setFinished] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // Stops a marking still on its way when the quiz closes.
  const [closing] = useState(() => new AbortController());

  useEffect(() => {
    send.current = aiFetch;
  });

  useEffect(() => () => closing.abort(), []);

  useEffect(() => {
    const asking = new AbortController();
    writeQuestions(ai, material, asking.signal).then(
      (written) => {
        if (asking.signal.aborted) return;
        if (written.length === 0) return setFailed(true);
        setAnswers(written.map(() => NO_ANSWER));
        setQuestions(written);
      },
      () => {
        if (!asking.signal.aborted) setFailed(true);
      },
    );
    return () => asking.abort();
  }, [asks]);

  const question = questions?.[index];
  const answer = answers[index];

  const change = (at: number, to: (answer: QuizAnswer) => QuizAnswer) =>
    setAnswers((current) => current.map((each, i) => (i === at ? to(each) : each)));

  const withHeard = answers.map((each, i) => (i === index && !each.outcome ? { ...each, typed: each.typed + heard } : each));

  const save = (questions: QuizQuestion[]) => {
    const thread = quizThread({
      agent: async () => {
        // LangChain loads only once a quiz has finished.
        const { startStudyAi } = require('../studyAi/session') as typeof import('../studyAi/session');
        return startStudyAi(user!.id, (path, init) => send.current(path, init)).agent;
      },
      ...(threadId ? { threadId, after: runEnd(threadId) } : {}),
    });
    thread.save(quizRecord({ id: randomUUID(), material, scope, mode, questions, answers, finishedAt: Date.now() })).catch((error) => {
      console.error('The quiz couldn’t be saved.', error);
      setSaveFailed(true);
    });
  };

  return {
    questions,
    failed,
    mode,
    setMode,
    index,
    answers,
    finished,
    saveFailed,
    /** What closing the quiz now would lose, in words, or undefined when nothing. */
    losing: finished && !saveFailed ? undefined : answersToLose(withHeard),
    askAgain: () => {
      setFailed(false);
      setAsks((count) => count + 1);
    },
    pick: (picked: number) => question && change(index, (current) => withPick(question, current, picked)),
    /** Changes what is typed, unless the question has been answered since, as words dictated can settle late. */
    type: (to: (typed: string) => string) =>
      change(index, (current) => (current.outcome ? current : { ...current, typed: to(current.typed) })),
    hear: setHeard,
    skip: () => question && change(index, (current) => skipped(current, formatOf(question, mode, current))),
    showChoices: () => change(index, (current) => ({ ...current, choicesShown: true })),
    countAsRight: () => change(index, countedRight),
    check: () => {
      if (!question || !answer) return;
      const at = index;
      change(at, (current) => ({ ...current, marking: true, markFailed: false }));
      markAnswer(ai, question, answer.typed.trim(), closing.signal).then(
        (mark) => change(at, (current) => withMark(current, mark)),
        () => change(at, (current) => withMark(current)),
      );
    },
    next: () => {
      if (!questions) return;
      if (index < questions.length - 1) return setIndex(index + 1);
      setFinished(true);
      save(questions);
    },
  };
}

export type Quiz = ReturnType<typeof useQuiz>;

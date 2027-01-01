import { randomUUID } from 'expo-crypto';
import type { Href } from 'expo-router';

// A link from outside the app can name no question here, so it can't have one sent.
const questions = new Map<string, string>();

/** Study AI, asking a question the user pressed to ask as it opens. */
export function studyAiAsking(question: string): Href {
  const asked = randomUUID();
  questions.set(asked, question);
  return { pathname: '/study-ai', params: { asked } };
}

/** The question Study AI was opened to ask, until it is sent. */
export const questionToAsk = (asked: string | undefined) => (asked ? questions.get(asked) : undefined);

export const questionSent = (asked: string) => questions.delete(asked);

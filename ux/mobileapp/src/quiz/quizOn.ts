import type { QuizScope } from '@memorylab/agent/quiz';
import type { Href } from 'expo-router';

/** The quiz screen on a scope. */
export const quizOn = (scope: QuizScope): Href => ({ pathname: '/quiz', params: { scope: JSON.stringify(scope) } });

/** The scope the quiz screen was opened on, or undefined when it was opened with none. */
export function scopeOf(param: string | undefined): QuizScope | undefined {
  try {
    return (JSON.parse(param ?? 'null') as QuizScope | null) ?? undefined;
  } catch {
    return undefined;
  }
}

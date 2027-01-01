import type { QuizScope } from '@memorylab/agent/quiz';
import type { Href } from 'expo-router';

// The router reads percent escapes in an address, more than once in some.
const written = (scope: QuizScope) => JSON.stringify(scope).replace(/%/g, '\\u0025');

/** The quiz screen on a scope, whose result is saved in the thread given, or else in one of its own. */
export const quizOn = (scope: QuizScope, thread?: string): Href => ({
  pathname: '/quiz',
  params: { scope: written(scope), ...(thread ? { thread } : {}) },
});

const isText = (value: unknown): value is string => typeof value === 'string';

const isTextOrNone = (value: unknown) => value === undefined || isText(value);

const isNamedNote = (note: any) => isText(note?.title) && isTextOrNone(note.id);

function isScope(scope: any): scope is QuizScope {
  if (scope?.total !== undefined && !Number.isInteger(scope.total)) return false;
  switch (scope?.kind) {
    case 'note':
      return isText(scope.noteId);
    case 'deck':
      return isText(scope.deckId) && (scope.noteIds === undefined || (Array.isArray(scope.noteIds) && scope.noteIds.every(isText)));
    case 'page':
      return isText(scope.pageId);
    case 'selection':
      return isText(scope.text) && isTextOrNone(scope.sourceId);
    case 'notes':
      return isText(scope.topic) && Array.isArray(scope.notes) && scope.notes.every(isNamedNote);
    default:
      return false;
  }
}

/** The scope the quiz screen was opened on, or undefined when a link gave it none, or one it can't read. */
export function scopeOf(param: string | undefined): QuizScope | undefined {
  try {
    const scope: unknown = JSON.parse(param ?? 'null');
    return isScope(scope) ? scope : undefined;
  } catch {
    return undefined;
  }
}

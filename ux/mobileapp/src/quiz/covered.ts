import type { QuizMaterial, QuizScope } from '@memorylab/agent/quiz';
import { quizMaterial } from '@memorylab/agent/quizMaterial';

import { appDatabase } from '@/storage/appDatabase';
import { shownOnScreen } from '@/studyAi/onScreen';

/** The notes a scope names, which can be open in a form. */
const named = (scope: QuizScope) =>
  scope.kind === 'note' ? [scope.noteId] : scope.kind === 'notes' ? scope.notes.flatMap(({ id }) => id ?? []) : [];

/** What a quiz on the scope covers, with each note it names as its open form holds it, or null when there is nothing to ask about. */
export async function covered(userId: string, scope: QuizScope): Promise<QuizMaterial | null> {
  const shown = await Promise.all(
    named(scope).map(async (id) => {
      const text = await shownOnScreen(id).catch(() => undefined);
      return text ? [{ id, ...text }] : [];
    }),
  );
  return quizMaterial(appDatabase(), userId, scope, shown.flat());
}

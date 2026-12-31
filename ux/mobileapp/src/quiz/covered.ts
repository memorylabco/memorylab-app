import type { QuizMaterial, QuizScope } from '@memorylab/agent/quiz';
import { quizMaterial } from '@memorylab/agent/quizMaterial';

import { appDatabase } from '@/storage/appDatabase';
import { shownOnScreen } from '@/studyAi/onScreen';

/** What a quiz on the scope covers, with a note as its open form holds it, or null when there is nothing to ask about. */
export async function covered(userId: string, scope: QuizScope): Promise<QuizMaterial | null> {
  const shown = scope.kind === 'note' ? await shownOnScreen(scope.noteId).catch(() => undefined) : undefined;
  return quizMaterial(appDatabase(), userId, scope, shown && scope.kind === 'note' ? { id: scope.noteId, ...shown } : undefined);
}

import type { AppliedChange } from '@memorylab/agent/changes';

import { draftChanged, draftOf } from '@/capture/draft';

const times = new Map<string, number>();

/** Counts each note whose form would show something else now, before the screens are told to read again. */
export function countChanges(changes: AppliedChange[]) {
  for (const { id, before, after } of changes) {
    if (before && draftChanged(draftOf(after), draftOf(before))) times.set(id, (times.get(id) ?? 0) + 1);
  }
}

/** How often Study AI has changed a note, or taken a change back, since the app opened. */
export const timesChanged = (noteId: string) => times.get(noteId) ?? 0;

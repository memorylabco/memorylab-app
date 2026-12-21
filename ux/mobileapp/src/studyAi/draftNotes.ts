import type { Draft, DraftedNote, Message } from '@memorylab/agent';

import type { NoteDraft } from '@/capture/draft';

/** The note form's fields for a draft. */
export function noteDraftOf(draft: DraftedNote): NoteDraft {
  return {
    title: draft.title,
    content: draft.content,
    deckId: draft.deckId,
    tags: draft.tags,
    ...(draft.flashcard ? { flashcard: { ...draft.flashcard } } : { cloze: { title: '', text: draft.cloze.text } }),
  };
}

/** The ids of the drafts a later answer changed. */
export function replacedDrafts(history: Message[]): Set<string> {
  return new Set(
    history.flatMap((message) => (message.role === 'assistant' ? (message.drafts ?? []).flatMap((draft) => draft.replaces ?? []) : [])),
  );
}

/** The drafts that Save would save: neither saved, removed nor changed later. */
export const toSave = (drafts: Draft[], replaced: Set<string>) =>
  drafts.filter((draft) => draft.status === 'drafted' && !replaced.has(draft.id));

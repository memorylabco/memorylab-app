import type { Draft, DraftedNote, DraftMark, Message } from '@memorylab/agent';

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

/** The history with what the user did with each draft in `marks`, by the draft's id. */
export function withMarks(history: Message[], marks: Map<string, DraftMark>): Message[] {
  return history.map((message) =>
    message.role === 'assistant' && message.drafts
      ? { ...message, drafts: message.drafts.map((draft) => (marks.has(draft.id) ? marked(draft, marks.get(draft.id)!) : draft)) }
      : message,
  );
}

function marked(draft: Draft, mark: DraftMark): Draft {
  const { status: _status, noteId: _noteId, ...note } = draft as Draft & { noteId?: string };
  return { ...note, ...mark } as Draft;
}

/** The drafts that Save would save: neither saved, removed nor changed later. */
export const toSave = (drafts: Draft[], replaced: Set<string>) =>
  drafts.filter((draft) => draft.status === 'drafted' && !replaced.has(draft.id));

import type { OpenDocument } from '../screenContext';
import type { StartQuizArgs } from '../tools/interaction';
import type { QuizScope } from './types';

/** What a quiz asked for in chat covers: the notes or page the model names or, failing those, the document `open`. */
export function askedScope({ topic, notes, pageId, total }: StartQuizArgs, open: OpenDocument | null): QuizScope | null {
  if (notes?.length) {
    return { kind: 'notes', topic, notes: notes.map(({ id, title }) => ({ ...(id ? { id } : {}), title })), total };
  }
  if (pageId) return { kind: 'page', pageId, total };
  switch (open?.contentType) {
    case 'note':
      return { kind: 'note', noteId: open.id, total };
    case 'deck':
      return { kind: 'deck', deckId: open.id, total };
    case 'page':
      return { kind: 'page', pageId: open.id, total };
    default:
      return null;
  }
}

import { clozeOf, flashcardOf, type CardKind, type Cloze, type Flashcard } from '../notes/details/fields';
import { unsavedDrafts } from '../notes/drafts';
import { unsavedForms } from '../notes/unsavedForms';
import type { Storage } from '../storage/storage';
import { typedText } from '../update/typedText';

/** Something the user wrote that is in this browser alone, and that only they can save. */
export type Unsaved =
  | { kind: 'note' | 'page' | 'flashcard' | 'cloze' | 'drafts'; id: string; title: string; path: string; count: number }
  | { kind: 'study-ai'; count: 1 };

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const named = (title: unknown, page: boolean) => text(title).trim() || (page ? 'Untitled page' : 'Untitled note');

type Card = { kind: CardKind; card: Flashcard | Cloze };
type Extracted = { drafts: { id: string }[] };

/** What signing out would lose that no sync can send, once every draft that can be saved has been. */
export async function unsavedWork(storage: Storage, userId: string): Promise<Unsaved[]> {
  const found: Unsaved[] = (await unsavedDrafts(storage, userId)).map(({ id, draft }) => ({
    kind: draft.page ? 'page' : 'note',
    id,
    title: named(draft.text.title, !!draft.page),
    path: `${draft.page ? '/pages' : '/notes'}/${encodeURIComponent(id)}`,
    count: 1,
  }));
  for (const { documentId: id, form, value } of unsavedForms(userId)) {
    const doc = await storage.read('getDocument', userId, id);
    // Its note or page has been deleted, so there is nothing left to save it to.
    if (!doc) continue;
    if (form === 'extracted-notes') {
      const count = (value as Extracted).drafts.length;
      if (count > 0) found.push({ kind: 'drafts', id, title: named(doc.title, true), path: `/pages/${encodeURIComponent(id)}`, count });
      continue;
    }
    const { kind, card } = value as Card;
    const stored = kind === 'flashcard' ? flashcardOf(doc) : clozeOf(doc);
    const blank = Object.values(card).every((field) => text(field).trim() === '');
    if ((blank && !stored) || JSON.stringify(card) === JSON.stringify(stored)) continue;
    found.push({ kind, id, title: named(doc.title, false), path: `/notes/${encodeURIComponent(id)}`, count: 1 });
  }
  // Study AI is all that holds typed text beside the screens Sign out is on.
  if (typedText() === 'lost') found.push({ kind: 'study-ai', count: 1 });
  const order = (work: Unsaved) => ('title' in work ? work.title : '\uffff');
  return found.sort((a, b) => order(a).localeCompare(order(b)));
}

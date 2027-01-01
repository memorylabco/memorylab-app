import { clozeOf, flashcardOf, type CardKind, type Cloze, type Flashcard } from '../notes/details/fields';
import { unsavedDrafts } from '../notes/drafts';
import { keptForms } from '../notes/unsavedForms';
import type { Storage } from '../storage/storage';
import { typedText } from '../update/typedText';

/** Something the user wrote that is in this browser alone, and that only they can save. */
export type Unsaved =
  | {
      kind: 'note' | 'page' | 'flashcard' | 'cloze' | 'drafts';
      title: string;
      path: string;
      count: number;
      /** Whether another open tab holds it, which no other tab can open or save. */
      elsewhere: boolean;
    }
  | { kind: 'study-ai'; count: 1 };

type Held = Exclude<Unsaved, { kind: 'study-ai' }>;

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const named = (title: unknown, page: boolean) => text(title).trim() || (page ? 'Untitled page' : 'Untitled note');
const noteAt = (id: string) => `/notes/${encodeURIComponent(id)}`;
const pageAt = (id: string) => `/pages/${encodeURIComponent(id)}`;

type Card = { kind: CardKind; card: Flashcard | Cloze };
type Extracted = { drafts: { id: string; title: string; content: string; submitted?: boolean }[] };

/** What signing out would lose that no sync can send, once every draft that can be saved has been. */
export async function unsavedWork(storage: Storage, userId: string): Promise<Unsaved[]> {
  const found = new Map<string, Held & { texts: Set<string> }>();
  // Two tabs can hold different work of one kind on one note, or the same.
  const add = (held: Omit<Held, 'count'>, ...texts: unknown[]) => {
    const key = `${held.path} ${held.kind} ${held.elsewhere}`;
    const known = found.get(key) ?? { ...held, count: 0, texts: new Set<string>() };
    for (const each of texts) known.texts.add(JSON.stringify(each));
    found.set(key, { ...known, count: known.texts.size });
  };

  for (const { id, draft, elsewhere } of await unsavedDrafts(storage, userId)) {
    const page = !!draft.page;
    add({ kind: page ? 'page' : 'note', title: named(draft.text.title, page), path: page ? pageAt(id) : noteAt(id), elsewhere }, draft.text);
  }

  for (const { documentId: id, form, value, elsewhere } of await keptForms(userId)) {
    const doc = await storage.read('getDocument', userId, id);
    // Its note or page has been deleted, so there is nothing left to save it to.
    if (!doc) continue;
    if (form === 'extracted-notes') {
      const drafts = [];
      for (const { id: draftId, title, content, submitted } of (value as Extracted).drafts) {
        // A page left before storage answered still holds the drafts it had sent to be saved.
        if (submitted && (await storage.read('noteState', userId, draftId)) !== 'missing') continue;
        drafts.push({ draftId, title, content });
      }
      if (drafts.length > 0) add({ kind: 'drafts', title: named(doc.title, true), path: pageAt(id), elsewhere }, ...drafts);
      continue;
    }
    const { kind, card } = value as Card;
    const stored = kind === 'flashcard' ? flashcardOf(doc) : clozeOf(doc);
    const blank = Object.values(card).every((field) => text(field).trim() === '');
    if ((blank && !stored) || JSON.stringify(card) === JSON.stringify(stored)) continue;
    add({ kind, title: named(doc.title, false), path: noteAt(id), elsewhere }, card);
  }

  const unsaved: Unsaved[] = [...found.values()].map(({ texts: _texts, ...held }) => held).sort((a, b) => a.title.localeCompare(b.title));
  // The screen behind Settings can hold typed text too, but only to filter a list by.
  return typedText('.study-ai') === 'lost' ? [...unsaved, { kind: 'study-ai', count: 1 }] : unsaved;
}

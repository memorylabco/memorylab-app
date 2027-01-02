import type { ContentDocument } from '@memorylab/core';

/** The account's own copy of a document, deleted ones too, as a deletion is an edit. */
export type Held = (id: string) => ContentDocument | undefined;

/** Whether the account lacks a document v1 left, or holds an earlier copy of it. */
export const laterThanHeld = (held: Held, copy: ContentDocument) => {
  const current = held(copy.id);
  return !current || current.updatedAt < copy.updatedAt;
};

type Placed = { doc: ContentDocument; write: boolean };

/** Where a kept document's deck or topic comes from: v1's copy where it's later than the account's, else the account's. */
export function place(held: Held, leftovers: ContentDocument[], id: unknown, contentType: string): Placed | undefined {
  if (typeof id !== 'string') return undefined;
  const copy = leftovers.find((doc) => doc.id === id && doc.contentType === contentType);
  if (copy && laterThanHeld(held, copy)) return { doc: copy, write: true };
  const current = held(id);
  return current && !current._deleted && current.contentType === contentType ? { doc: current, write: false } : undefined;
}

/** The documents to write to keep a note or a page, itself last, with no deck or topic where the account would have none. */
export function keeping(held: Held, leftovers: ContentDocument[], note: ContentDocument): ContentDocument[] {
  if (note.contentType === 'page') {
    const topic = place(held, leftovers, note.topicId, 'topic');
    return [...(topic?.write ? [topic.doc] : []), { ...note, topicId: topic ? note.topicId : null }];
  }
  const deck = place(held, leftovers, note.topicId, 'deck');
  const topic = deck?.write ? place(held, leftovers, deck.doc.topicId, 'topic') : undefined;
  return [
    ...(topic?.write ? [topic.doc] : []),
    ...(deck?.write ? [{ ...deck.doc, topicId: topic ? deck.doc.topicId : null }] : []),
    { ...note, topicId: deck ? note.topicId : null },
  ];
}

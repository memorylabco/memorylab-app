import { foldedTag, listTags, tagsOf, type ListedTag, type Tagging } from '@memorylab/core';
import { and, eq, sql } from 'drizzle-orm';

import { getDocument, recordRemovedTag, updateDocument } from './content';
import type { Database } from './database';
import { content } from './schema';

/** Each tag spelling on each note not deleted, archived ones too, since renaming or removing a tag reaches them. */
function taggings(db: Database, userId: string): Tagging[] {
  return db
    .select({ id: content.id, tag: sql<string>`tag.value`, archived: content.archived })
    .from(content)
    .innerJoin(sql`json_each(${content.document}, '$.tags') as tag`, sql`tag.type = 'text'`)
    .where(
      and(
        eq(content.userId, userId),
        eq(content.deleted, false),
        eq(content.contentType, 'note'),
        eq(sql`json_type(${content.document}, '$.tags')`, 'array'),
      ),
    )
    .all();
}

/** Every tag, archived notes' ones too. */
export const tagList = (db: Database, userId: string): ListedTag[] => listTags(taggings(db, userId));

const notesTagged = (all: Tagging[], keys: ReadonlySet<string>) => [
  ...new Set(all.filter(({ tag }) => keys.has(foldedTag(tag))).map(({ id }) => id)),
];

/** Puts `tag` where the note's first tag of `keys` was, dropping the others; `undefined` drops them all. */
function retag(db: Database, userId: string, ids: string[], keys: ReadonlySet<string>, tag?: string): string[] {
  return ids.flatMap((id) => {
    const tags = tagsOf(getDocument(db, userId, id));
    let placed = tag === undefined;
    const next = tags.flatMap((kept) => {
      if (!keys.has(foldedTag(kept))) return [kept];
      if (placed) return [];
      placed = true;
      return [tag!];
    });
    if (JSON.stringify(next) === JSON.stringify(tags)) return [];
    updateDocument(db, userId, id, { tags: next });
    return [id];
  });
}

/** `gone` when no note has the tag any more, which a write in another tab, or a sync, can cause. */
export type TagChange = { gone: boolean; changed: string[] };

/**
 * Renames the tag, in any case, on every note that has it, to `to` as typed, or on none. A note with `to` in another
 * spelling takes the spelling typed, so renaming to a tag that exists merges the two.
 */
export function renameTag(db: Database, userId: string, from: string, to: string): TagChange {
  const tag = to.trim();
  if (!tag) throw new Error('A tag needs a name');
  return db.transaction((tx) => {
    const all = taggings(tx, userId);
    if (notesTagged(all, new Set([foldedTag(from)])).length === 0) return { gone: true, changed: [] };
    if (foldedTag(from) !== foldedTag(tag)) recordRemovedTag(tx, userId, from);
    const keys = new Set([foldedTag(from), foldedTag(tag)]);
    return { gone: false, changed: retag(tx, userId, notesTagged(all, keys), keys, tag) };
  });
}

/** Takes the tag, in any case, off every note that has it, or off none. */
export function removeTag(db: Database, userId: string, name: string): TagChange {
  const keys = new Set([foldedTag(name)]);
  return db.transaction((tx) => {
    const ids = notesTagged(taggings(tx, userId), keys);
    if (ids.length > 0) recordRemovedTag(tx, userId, name);
    return { gone: ids.length === 0, changed: retag(tx, userId, ids, keys) };
  });
}

import { getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';

import { folded, tagsOf } from '../notes/details/fields';
import { listTags, type ListedTag, type Tagging } from './listTags';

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
  ...new Set(all.filter(({ tag }) => keys.has(folded(tag))).map(({ id }) => id)),
];

/** Puts `tag` where the note's first tag of `keys` was, dropping the others; `undefined` drops them all. */
function retag(db: Database, userId: string, ids: string[], keys: ReadonlySet<string>, tag?: string): string[] {
  return ids.flatMap((id) => {
    const tags = tagsOf(getDocument(db, userId, id));
    let placed = tag === undefined;
    const next = tags.flatMap((kept) => {
      if (!keys.has(folded(kept))) return [kept];
      if (placed) return [];
      placed = true;
      return [tag!];
    });
    if (JSON.stringify(next) === JSON.stringify(tags)) return [];
    updateDocument(db, userId, id, { tags: next });
    return [id];
  });
}

/** `gone` when no note has the tag any more, which a write in another tab can cause. */
export type TagChange = { gone: boolean; changed: string[] };

/**
 * Renames the tag, in any case, on every note that has it, to `to` as typed. A note with `to` in another spelling
 * takes the spelling typed, so renaming to a tag that exists merges the two. Each of these writes runs in the storage
 * worker's one transaction.
 */
export function renameTag(db: Database, userId: string, from: string, to: string): TagChange {
  const tag = to.trim();
  if (!tag) throw new Error('A tag needs a name');
  const all = taggings(db, userId);
  if (notesTagged(all, new Set([folded(from)])).length === 0) return { gone: true, changed: [] };
  const keys = new Set([folded(from), folded(tag)]);
  return { gone: false, changed: retag(db, userId, notesTagged(all, keys), keys, tag) };
}

export function removeTag(db: Database, userId: string, name: string): TagChange {
  const keys = new Set([folded(name)]);
  const ids = notesTagged(taggings(db, userId), keys);
  return { gone: ids.length === 0, changed: retag(db, userId, ids, keys) };
}

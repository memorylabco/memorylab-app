import { getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq, sql } from 'drizzle-orm';

import { folded, tagsOf } from '../notes/details/fields';

/** A tag as Manage tags lists it, its spellings in every case counted as one. */
export type ListedTag = { name: string; notes: number };

type Tagging = { id: string; tag: string };

/** Each tag spelling on each note not deleted, archived ones too, since renaming or removing a tag reaches them. */
function taggings(db: Database, userId: string): Tagging[] {
  return db
    .select({ id: content.id, tag: sql<string>`tag.value` })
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

const byName = (a: string, b: string) => a.localeCompare(b);

/** Every tag, most used first, named by the spelling most notes use. */
export function tagList(db: Database, userId: string): ListedTag[] {
  const tags = new Map<string, { notes: Set<string>; spellings: Map<string, Set<string>> }>();
  for (const { id, tag } of taggings(db, userId)) {
    const key = folded(tag);
    const found = tags.get(key) ?? { notes: new Set(), spellings: new Map() };
    tags.set(key, found);
    found.notes.add(id);
    found.spellings.set(tag, (found.spellings.get(tag) ?? new Set()).add(id));
  }
  return [...tags.values()]
    .map(({ notes, spellings }) => ({
      name: [...spellings].sort(([a, m], [b, n]) => n.size - m.size || byName(a, b))[0]![0],
      notes: notes.size,
    }))
    .sort((a, b) => b.notes - a.notes || byName(a.name, b.name));
}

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

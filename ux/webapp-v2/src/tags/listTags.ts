import { folded } from '../notes/details/fields';

/** A tag as Manage tags lists it, its spellings in every case counted as one. */
export type ListedTag = { name: string; notes: number; archived: number };

export type Tagging = { id: string; tag: string; archived: boolean };

const byName = (a: string, b: string) => a.localeCompare(b);

/** Every tag on these notes, most used first, named by the spelling most of them use. */
export function listTags(taggings: Tagging[]): ListedTag[] {
  const tags = new Map<string, { notes: Set<string>; archived: Set<string>; spellings: Map<string, Set<string>> }>();
  for (const { id, tag, archived } of taggings) {
    const key = folded(tag);
    const found = tags.get(key) ?? { notes: new Set(), archived: new Set(), spellings: new Map() };
    tags.set(key, found);
    found.notes.add(id);
    if (archived) found.archived.add(id);
    found.spellings.set(tag, (found.spellings.get(tag) ?? new Set()).add(id));
  }
  return [...tags.values()]
    .map(({ notes, archived, spellings }) => ({
      name: [...spellings].sort(([a, m], [b, n]) => n.size - m.size || byName(a, b))[0]![0],
      notes: notes.size,
      archived: archived.size,
    }))
    .sort((a, b) => b.notes - a.notes || byName(a.name, b.name));
}

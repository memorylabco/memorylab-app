import type { ContentDocument } from './contentDocument';

/** A tag as it is compared, since its spellings in every case are one tag. */
export const foldedTag = (tag: string) => tag.toLocaleLowerCase();

export const sameTag = (a: string, b: string) => foldedTag(a) === foldedTag(b);

export function tagsOf(note: ContentDocument | undefined): string[] {
  return Array.isArray(note?.tags) ? note.tags.filter((tag): tag is string => typeof tag === 'string') : [];
}

/** The tags with the typed one added, trimmed, unless the note has it in any case. */
export function withTag(tags: string[], typed: string): string[] {
  const tag = typed.trim();
  return tag && !tags.some((kept) => sameTag(kept, tag)) ? [...tags, tag] : tags;
}

/** Each tag once, in the first spelling given. */
export function distinctTags(tags: string[]): string[] {
  return tags.reduce<string[]>((kept, tag) => withTag(kept, tag), []);
}

/** A tag as a list to manage them shows it, its spellings in every case counted as one. */
export type ListedTag = { name: string; notes: number; archived: number };

export type Tagging = { id: string; tag: string; archived: boolean };

const byName = (a: string, b: string) => a.localeCompare(b);

/** Every tag on these notes, most used first, named by the spelling most of them use. */
export function listTags(taggings: Tagging[]): ListedTag[] {
  const tags = new Map<string, { notes: Set<string>; archived: Set<string>; spellings: Map<string, Set<string>> }>();
  for (const { id, tag, archived } of taggings) {
    const key = foldedTag(tag);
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

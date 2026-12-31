import { diffWordsWithSpace } from 'diff';

export type Edit = { kind: 'same' | 'removed' | 'added'; text: string };

// Beyond this many changed words, or with less than this much kept, marking each word reads worse than the two texts.
const MOST_CHANGED = 2000;
const LEAST_KEPT = 0.6;

const LINK = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;

/** Note links with their ids left out, unless one title links to two notes, when only the ids tell them apart. */
function withoutIds(texts: [string, string]): [string, string] {
  const ids = new Map<string, string>();
  for (const [, id, title] of texts.join('\n').matchAll(LINK)) {
    if (ids.has(title!) && ids.get(title!) !== id) return texts;
    ids.set(title!, id!);
  }
  return texts.map((text) => text.replace(LINK, '[[$2]]')) as [string, string];
}

/** The words an edit changes, with the text around them, or null when it changes too much to mark word by word. */
export function textEdits(before: string, after: string): Edit[] | null {
  const [from, to] = withoutIds([before, after]);
  const parts = diffWordsWithSpace(from, to, { maxEditLength: MOST_CHANGED });
  if (!parts) return null;
  const kept = parts.reduce((sum, part) => sum + (part.added || part.removed ? 0 : part.value.length), 0);
  if (kept < LEAST_KEPT * Math.min(from.length, to.length)) return null;

  const edits: Edit[] = [];
  let removed = '';
  let added = '';
  const flush = () => {
    const space = removed && added ? /[^\S\n]*$/.exec(removed)![0] : '';
    const shared = space && added.endsWith(space) ? space : '';
    const cut = (text: string) => text.slice(0, text.length - shared.length);
    if (cut(removed)) edits.push({ kind: 'removed', text: cut(removed) });
    if (cut(added)) edits.push({ kind: 'added', text: cut(added) });
    if (shared) edits.push({ kind: 'same', text: shared });
    removed = added = '';
  };
  parts.forEach((part, at) => {
    if (part.removed) removed += part.value;
    else if (part.added) added += part.value;
    // A space between two changed words belongs to the change, so a changed phrase reads as one.
    else if ((removed || added) && at < parts.length - 1 && /^[^\S\n]+$/.test(part.value)) {
      removed += part.value;
      added += part.value;
    } else {
      flush();
      edits.push({ kind: 'same', text: part.value });
    }
  });
  flush();
  return edits;
}

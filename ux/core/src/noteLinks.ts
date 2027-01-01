/** A note as a link names it. */
export interface NoteRef {
  id: string;
  title: string;
}

// In a table a link's bar is written `\|`, as a bar on its own would end the cell.
const WIKI_LINK_RE = /\[\[([^[\]|]+?)\\?\|([^\]]+)\]\]/g;
const PENDING_LINK_RE = /\[\[([^\]|]+)\]\]/g;

/**
 * Replaces both wiki-link forms with their display text, leaving no raw
 * brackets or ids behind:
 *   Resolved: [[noteId|displayText]] -> displayText
 *   Pending:  [[title]]              -> title
 * Resolved links are handled first so the pending pass only ever sees bracket
 * pairs with no pipe.
 */
export const stripNoteLinks = (content: string): string =>
  content.replace(WIKI_LINK_RE, '$2').replace(PENDING_LINK_RE, '$1');

/** The notes the markdown links to, each once, in order, as its first link names it. */
export function linkedNotes(content: string): NoteRef[] {
  const seen = new Map<string, NoteRef>();
  for (const [, id, title] of content.matchAll(WIKI_LINK_RE)) if (!seen.has(id!)) seen.set(id!, { id: id!, title: title! });
  return [...seen.values()];
}

/** The markdown with each link to a note replaced by what `replace` gives for it, told how the link is written. */
export const replaceNoteLinks = (content: string, replace: (link: NoteRef, written: string) => string): string =>
  content.replace(WIKI_LINK_RE, (written, id: string, title: string) => replace({ id, title }, written));

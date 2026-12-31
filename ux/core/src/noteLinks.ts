/** A note as a link names it. */
export interface NoteRef {
  id: string;
  title: string;
}

const WIKI_LINK_RE = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;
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

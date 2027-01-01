import { linesInTables } from './formulas';

/** A note as a link names it. */
export interface NoteRef {
  id: string;
  title: string;
}

/**
 * A link to a note, its id and the text it shows. In a table its bar is written `\|`, as a bar on its own would end the
 * cell. A `[[` that opens no link is passed over, so the link after it is still found.
 */
export const NOTE_LINK = /\[\[([^[\]|]+?)\\?\|((?:(?!\[\[)[^\]])+)\]\]/g;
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
  content.replace(NOTE_LINK, '$2').replace(PENDING_LINK_RE, '$1');

/** The notes the markdown links to, each once, in order, as its first link names it. */
export function linkedNotes(content: string): NoteRef[] {
  const seen = new Map<string, NoteRef>();
  for (const [, id, title] of content.matchAll(NOTE_LINK)) if (!seen.has(id!)) seen.set(id!, { id: id!, title: title! });
  return [...seen.values()];
}

/** The markdown with each link to a note replaced by what `replace` gives for it, told how the link is written. */
export const replaceNoteLinks = (content: string, replace: (link: NoteRef, written: string) => string): string =>
  content.replace(NOTE_LINK, (written, id: string, title: string) => replace({ id, title }, written));

/**
 * The markdown with each link that only names a title, `[[title]]`, going to the note now written under it. In a table
 * the link's bar is escaped, as it would end the cell.
 */
export function pointLinks(content: string, title: string, id: string): string {
  const [first = '', ...rest] = content.split(`[[${title}]]`);
  if (rest.length === 0) return content;
  const inTables = linesInTables(content);
  let line = 0;
  let pointed = first;
  let before = first;
  for (const after of rest) {
    line += before.split('\n').length - 1;
    pointed += `[[${id}${inTables[line] ? '\\|' : '|'}${title}]]${after}`;
    before = title + after;
  }
  return pointed;
}

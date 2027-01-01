import { wordsInTables } from './markdownCode';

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
  const around = content.split(`[[${title}]]`);
  if (around.length === 1) return content;
  const withLinks = (link: (at: number) => string) => around.reduce((text, after, at) => text + link(at - 1) + after);
  // Each link stands as a word of its own, in characters no keyboard types, while the tables are found.
  const inTable = new Set<number>();
  const findIn = (word: (at: number) => string) => {
    const words = around.slice(1).map((_, at) => word(at));
    const found = wordsInTables(withLinks(word), words);
    words.forEach((each, at) => found.has(each) && inTable.add(at));
  };
  findIn((at) => `\uE000${at}\uE001`);
  // A bar of its own can also make a table, of a line above one of dashes.
  findIn((at) => `\uE000${at}${inTable.has(at) ? '' : '|'}\uE001`);
  return withLinks((at) => `[[${id}${inTable.has(at) ? '\\|' : '|'}${title}]]`);
}

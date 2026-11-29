export { stripNoteLinks } from '@memorylab/core';

const WIKI_LINK_RE = /\[\[([^\]|]+)\|([^\]]+)\]\]/g;

/**
 * Replaces [[noteId|displayText]] with real, separately-marked bracket spans
 * around the note-id span, e.g.
 * <span class="note-link-bracket" data-bracket-side="open">[[</span><span data-note-id="noteId">displayText</span><span class="note-link-bracket" data-bracket-side="close">]]</span>.
 * Used when loading note content into Tiptap so the NoteLink mark can parse
 * it. The brackets are parsed by NoteLinkBracket (see extensions/NoteLink.js)
 * into real, positioned text — not synthesized by a decoration — so cursor
 * math always matches what's rendered. data-bracket-side is what keeps two
 * adjacent links with no separator ("[[A]][[B]]") from having their
 * touching "]]"/"[[" runs merged into one range by getMarkRange.
 */
export const preprocessNoteLinks = (content: string): string =>
  content.replace(
    WIKI_LINK_RE,
    '<span class="note-link-bracket" data-bracket-side="open">[[</span><span data-note-id="$1">$2</span><span class="note-link-bracket" data-bracket-side="close">]]</span>',
  );

const NOTE_LINK_SPANS_RE =
  /<span class="note-link-bracket" data-bracket-side="open">\[\[<\/span><span data-note-id="([^\]|]+)">([^\]]+?)<\/span><span class="note-link-bracket" data-bracket-side="close">\]\]<\/span>/g;

/** Undoes preprocessNoteLinks. */
export const restoreNoteLinks = (content: string): string => content.replace(NOTE_LINK_SPANS_RE, '[[$1|$2]]');

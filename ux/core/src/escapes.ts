// Code keeps its backslashes, so fenced code and code spans are passed over whole. A span ends with its paragraph.
const FENCED = String.raw`^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*(\`{3,}|~{3,})[^\n]*(?:\n(?![ \t>]*\1)[^\n]*)*(?:\n[ \t>]*\1[^\n]*)?`;
const SPAN = String.raw`(\`+)(?!\`)(?:(?!\n[ \t]*\n)[\s\S])*?[^\`]\2(?!\`)`;
const ESCAPED = String.raw`\\([!-/:-@[-\`{-~])`;
const PARTS = new RegExp(`${FENCED}|${SPAN}|${ESCAPED}`, 'gm');

/** A note's markdown without the backslashes that keep a character as text, as the editor writes them. */
export const withoutEscapes = (markdown: string): string =>
  markdown.includes('\\')
    ? markdown.replace(PARTS, (part: string, _fence?: string, _marks?: string, character?: string) => character ?? part)
    : markdown;

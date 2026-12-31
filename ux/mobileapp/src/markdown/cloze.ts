export type ClozePart = { text: string } | { answer: string; blank: number };

export function clozeParts(text: string): ClozePart[] {
  const parts: ClozePart[] = [];
  const blanks = /\{\{([^}]+)\}\}/g;
  let last = 0;
  let blank = 0;
  for (const match of text.matchAll(blanks)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ answer: match[1], blank: ++blank });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

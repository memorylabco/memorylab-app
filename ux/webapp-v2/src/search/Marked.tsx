import { searchRanges } from '@memorylab/core';
import type { ReactNode } from 'react';

/** The text with the query marked where it holds it, or each of the query's words where it doesn't hold them together. */
export function Marked({ text, query, compared }: { text: string; query: string; compared?: (text: string) => string }) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const { start, end } of searchRanges(text, query, compared)) {
    if (start > from) parts.push(text.slice(from, start));
    parts.push(<mark key={start}>{text.slice(start, end)}</mark>);
    from = end;
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
}

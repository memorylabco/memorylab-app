import type { SearchTerms } from '@memorylab/core';
import { desc, ne, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';

// Replacing apostrophes in every note takes time, and only a word with one needs it.
const compared = (column: SQLWrapper, { phrase }: SearchTerms) =>
  phrase.includes("'") ? sql`replace(replace(${column}, '’', ''''), '‘', '''')` : column;

// instr, unlike LIKE, gives % and _ no meaning.
const contains = (column: SQLWrapper, text: string | SQLWrapper) => ne(sql`instr(${column}, ${text})`, 0);

const holdsText = (columns: SQLWrapper[], text: string | SQLWrapper) => or(...columns.map((column) => contains(column, text)))!;

// The words are one value, as SQLite limits a statement's length and a whole page can be pasted into a search.
const wordsOf = ({ words }: SearchTerms) => sql`json_each(${JSON.stringify(words)}) as word`;
const word = sql`word.value`;

/** Whether the lowered columns hold every word searched for between them. */
export function columnsHoldWords(columns: SQLWrapper[], terms: SearchTerms): SQL {
  const texts = columns.map((column) => compared(column, terms));
  const [only, ...others] = terms.words;
  if (others.length === 0) return holdsText(texts, only!);
  // A column can be null, and then instr is too.
  return sql`not exists (select 1 from ${wordsOf(terms)} where ${holdsText(texts, word)} is not true)`;
}

/** Orders matches as searchRank ranks them: the exact phrase in the title, then in any column, then more words in the title. */
export function bestFirst(title: SQLWrapper, columns: SQLWrapper[], terms: SearchTerms): SQL[] {
  const inTitle = compared(title, terms);
  const phraseInTitle = desc(contains(inTitle, terms.phrase));
  if (terms.phrase === terms.words[0]) return [phraseInTitle];
  const texts = columns.map((column) => compared(column, terms));
  return [
    phraseInTitle,
    desc(sql`${holdsText(texts, terms.phrase)} is true`),
    desc(sql`(select count(*) from ${wordsOf(terms)} where ${contains(inTitle, word)})`),
  ];
}

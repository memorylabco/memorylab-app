import { searchText } from '@memorylab/core';

/** A note as search compares it: lowered, with straight apostrophes. */
export type Searched = { title: string; text: string };

// Words a question is asked with, which say nothing of its subject.
const ASKING = new Set(
  (
    'a an and any about as at be been are is was were by can could did do does for from had has have how i if in into it its me my of on or ' +
    'should so some than that the their them then there these they this those to was we what when where which who whom whose why will with would you your ' +
    'explain explains explained describe describes tell show find give list note notes work works worked working mean means happen happens'
  ).split(' '),
);

const LETTER = /\p{L}|\p{N}/u;
// Scripts that put no space between words, where a word can start anywhere.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

// Long enough that what is left of a word still says which word it was.
const SHORTEST = 4;

/** The word without its English ending, so "spacing" finds "spaced" and "memories" finds "memory". */
function stem(word: string): string {
  const base = word.replace(/'s$/, '');
  for (const ending of ['ings', 'ing', 'ies', 'ed', 'es', 's', 'e', 'y']) {
    if (base.endsWith(ending) && !base.endsWith('ss') && base.length - ending.length >= SHORTEST) return base.slice(0, -ending.length);
  }
  return base;
}

function holds(text: string, start: string): boolean {
  if (UNSPACED.test(start)) return text.includes(start);
  for (let at = text.indexOf(start); at >= 0; at = text.indexOf(start, at + 1)) {
    if (at === 0 || !LETTER.test(text[at - 1]!)) return true;
  }
  return false;
}

/** The words of a query that say what it is about, without the punctuation around them, or all of them if none do. */
export function subjectWords(query: string): string[] {
  const words = [...new Set(searchText(query).split(/[^\p{L}\p{N}\p{M}'+#-]+/u).map((word) => word.replace(/^['+#-]+|['-]+$/g, '')).filter(Boolean))];
  const subject = words.filter((word) => !ASKING.has(word));
  return subject.length ? subject : words;
}

/**
 * The notes that hold some of the words, each with those it holds: first those with the most, where a word few notes
 * hold counts for more, and one in the title for more than one in the text.
 */
export function holdingSome<T>(notes: T[], words: string[], searched: (note: T) => Searched): { note: T; holds: string[] }[] {
  const stems = words.map((word) => ({ word, start: stem(word) }));
  const found = notes.flatMap((note) => {
    const { title, text } = searched(note);
    const inTitle = stems.filter(({ start }) => holds(title, start)).map(({ word }) => word);
    const held = stems.filter(({ word, start }) => inTitle.includes(word) || holds(text, start)).map(({ word }) => word);
    return held.length ? [{ note, holds: held, inTitle }] : [];
  });
  const weight = new Map(words.map((word) => [word, Math.log(1 + notes.length / Math.max(1, found.filter((each) => each.holds.includes(word)).length))]));
  const score = ({ holds, inTitle }: (typeof found)[number]) =>
    holds.reduce((sum, word) => sum + weight.get(word)! * (inTitle.includes(word) ? 1.5 : 1), 0);
  return found.sort((a, b) => score(b) - score(a)).map(({ note, holds }) => ({ note, holds }));
}

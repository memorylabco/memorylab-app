import { searchText } from '@memorylab/core';

/** A note as search compares it: lowered, with straight apostrophes. */
export type Searched = { title: string; text: string };

// Words a question is asked with, which say nothing of its subject.
const ASKING = new Set(
  (
    'a an and any about as at be been are is was were by can could did do does for from had has have how i if in into it its me my of on or ' +
    'should so some than that the their them then there these they this those to was we what when where which who whom whose why will with would you your ' +
    'explain explains explained describe describes tell show find give list note notes work works mean means happen happens'
  ).split(' '),
);

const LETTER = /\p{L}|\p{N}/u;
// Scripts that put no space between words, where a word can start anywhere.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

// Long enough that what is left of a word still says which word it was.
const SHORTEST = 4;

/** The word without its English ending, which "spacing" shares with "spaced", and "memories" with "memory". */
function stem(word: string): string {
  const base = word.replace(/'s$/, '');
  for (const ending of ['ings', 'ing', 'ies', 'ed', 'es', 's', 'e', 'y']) {
    if (base.endsWith(ending) && !base.endsWith('ss') && base.length - ending.length >= SHORTEST) return base.slice(0, -ending.length);
  }
  return base;
}

/** Whether the text holds the word, at the start of one of its own, or another form of it. */
function holds(text: string, word: string): boolean {
  if (UNSPACED.test(word)) return text.includes(word);
  const form = stem(word);
  // Most notes hold no form of it, and a long text takes time to split.
  if (!text.includes(form)) return false;
  if (wordsIn(text).some((each) => stem(each) === form)) return true;
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (at === 0 || !LETTER.test(text[at - 1]!)) return true;
  }
  return false;
}

/** The words of a text as search compares it, without the punctuation around them. */
export const wordsIn = (text: string): string[] => [
  ...new Set(text.split(/[^\p{L}\p{N}\p{M}'+#-]+/u).map((word) => word.replace(/^['+#-]+|['-]+$/g, '')).filter(Boolean)),
];

/** The words of a query that say what it is about, or all of them if none do. */
export function subjectWords(query: string): string[] {
  const words = wordsIn(searchText(query));
  const subject = words.filter((word) => !ASKING.has(word));
  return subject.length ? subject : words;
}

/**
 * The notes that hold some of the words, each with those it holds: first those with the most, where a word few notes
 * hold counts for more, and one in the title for more than one in the text.
 */
export function holdingSome<T>(notes: T[], words: string[], searched: (note: T) => Searched): { note: T; holds: string[] }[] {
  const found = notes.flatMap((note) => {
    const { title, text } = searched(note);
    const inTitle = words.filter((word) => holds(title, word));
    const held = words.filter((word) => inTitle.includes(word) || holds(text, word));
    return held.length ? [{ note, holds: held, inTitle }] : [];
  });
  const weight = new Map(words.map((word) => [word, Math.log(1 + notes.length / Math.max(1, found.filter((each) => each.holds.includes(word)).length))]));
  const score = ({ holds, inTitle }: (typeof found)[number]) =>
    holds.reduce((sum, word) => sum + weight.get(word)! * (inTitle.includes(word) ? 1.5 : 1), 0);
  return found.sort((a, b) => score(b) - score(a)).map(({ note, holds }) => ({ note, holds }));
}

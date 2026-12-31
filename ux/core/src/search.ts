/** What someone typed to search for: all of it, and its words, which can be found in any order. */
export type SearchTerms = { phrase: string; words: string[] };

/** Text as search compares it: lower case, with straight apostrophes. */
export const searchText = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'");

/** The query's terms, compared as `compared` compares the text they are looked for in. */
export function searchTerms(query: string, compared: (text: string) => string = searchText): SearchTerms {
  const words = compared(query).split(/\s+/).filter(Boolean);
  return { phrase: words.join(' '), words: [...new Set(words)] };
}

export const holdsWords = (text: string, { words }: SearchTerms) => words.every((word) => text.includes(word));

/**
 * How well a title and the text under it match, or undefined when they don't hold every word between them. The exact
 * phrase in the title ranks highest, then in the text, then more of the words in the title.
 */
export function searchRank(title: string, text: string, terms: SearchTerms): number | undefined {
  const { phrase, words } = terms;
  if (!words.every((word) => title.includes(word) || text.includes(word))) return undefined;
  const phrased = title.includes(phrase) ? 2 : text.includes(phrase) ? 1 : 0;
  return phrased * (words.length + 1) + words.filter((word) => title.includes(word)).length;
}

/** A document's tags as search reads them: each after a #, so a query finds one with the # or without it. */
export const tagsText = (tags: unknown): string => tagLines(tags).join('\n');

const tagLines = (tags: unknown) => (Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string').map((tag) => `#${tag}`) : []);

/** The tags, each after a #, that hold a word of the query which none of a found note's other texts holds. */
export function tagsFound(tags: unknown, texts: unknown[], query: string): string[] {
  const others = texts.map((text) => (typeof text === 'string' ? searchText(text) : ''));
  const missing = searchTerms(query).words.filter((word) => !others.some((text) => text.includes(word)));
  return tagLines(tags).filter((tag) => missing.some((word) => searchText(tag).includes(word)));
}

export type TextRange = { start: number; end: number };

/** The places in `text` to mark for the query: the exact phrase where the text holds it, or else each of its words. */
export function searchRanges(text: string, query: string, compared: (text: string) => string = searchText): TextRange[] {
  const { phrase, words } = searchTerms(query, compared);
  if (!phrase) return [];
  const whole = compared(text);
  // Lowering can lengthen a letter, and dropping an accent shorten one, so each place found is mapped back to the text.
  const starts: number[] = [];
  const ends: number[] = [];
  let haystack = whole;
  if (whole.length !== text.length) {
    let at = 0;
    for (const letter of text) {
      const units = compared(letter).length;
      for (let unit = 0; unit < units; unit++) {
        starts.push(at);
        ends.push(at + letter.length);
      }
      at += letter.length;
      if (units === 0 && ends.length > 0) ends[ends.length - 1] = at;
    }
    // A final sigma lowers by its place in the word.
    if (whole.length !== starts.length) haystack = [...text].map(compared).join('');
  }
  const mapped = starts.length > 0;
  const found: TextRange[] = [];
  const find = (needle: string) => {
    for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length)) {
      const last = at + needle.length;
      found.push(mapped ? { start: starts[at]!, end: ends[last - 1]! } : { start: at, end: last });
    }
  };
  find(phrase);
  if (found.length === 0) words.forEach(find);
  found.sort((a, b) => a.start - b.start);
  return found.reduce<TextRange[]>((joined, range) => {
    const last = joined[joined.length - 1];
    if (last && range.start < last.end) last.end = Math.max(last.end, range.end);
    else joined.push({ ...range });
    return joined;
  }, []);
}

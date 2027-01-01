const mostNewTags = 2;
const mostWords = 3;
const mostCharacters = 30;

// Any note could have one of these, so it groups nothing. The AI is asked to avoid them in every language.
const broad = [
  'concept', 'draft', 'fact', 'general', 'idea', 'important', 'info', 'information', 'knowledge', 'learning', 'memo',
  'misc', 'miscellaneous', 'my', 'note', 'other', 'random', 'revision', 'study', 'stuff', 'subject', 'thing', 'todo',
  'topic', 'untitled',
];

export const foldedTag = (tag: string) => tag.trim().toLowerCase();

/** The tag without the case, Latin accents, spaces, hyphens and apostrophes one word can be written with. */
const letters = (tag: string) =>
  foldedTag(tag)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/[\s\-_'’]+/g, '');

const isPluralOf = (plural: string, word: string) =>
  word.length >= 3 &&
  !plural.endsWith('ss') &&
  (plural === `${word}s` || plural === `${word}es` || (word.endsWith('y') && plural === `${word.slice(0, -1)}ies`));

function isSameWord(a: string, b: string): boolean {
  const [one, two] = [letters(a), letters(b)];
  return one === two || isPluralOf(one, two) || isPluralOf(two, one);
}

const digits = (text: string) => text.replace(/\D/g, '');

/** Whether one letter added, dropped, changed or swapped with the next makes one tag the other. */
function isSpelledAlmostAs(a: string, b: string): boolean {
  const [short, long] = [[...letters(a)], [...letters(b)]].sort((x, y) => x.length - y.length) as [string[], string[]];
  // A letter apart, short words and numbered ones are usually different subjects.
  if (short.length < 5 || long.length - short.length > 1 || digits(a) !== digits(b)) return false;
  let start = 0;
  while (start < short.length && short[start] === long[start]) start += 1;
  const rest = (word: string[], from: number) => word.slice(from).join('');
  if (long.length > short.length) return rest(short, start) === rest(long, start + 1);
  return (
    rest(short, start + 1) === rest(long, start + 1) ||
    (short[start] === long[start + 1] && short[start + 1] === long[start] && rest(short, start + 2) === rest(long, start + 2))
  );
}

const isNearCopyOf = (a: string, b: string) => isSameWord(a, b) || isSpelledAlmostAs(a, b);

const words = (tag: string) => tag.split(/[^\p{L}\p{M}\p{N}]+/u).filter((word) => word !== '');

const isBroad = (tag: string) => words(tag).every((word) => broad.some((other) => isSameWord(word, other)));

const written = (tag: string) =>
  tag
    .trim()
    .replace(/^#+/, '')
    .replace(/[\s.,:;!?]+$/, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

const canBeMade = (tag: string) => [...tag].length <= mostCharacters && words(tag).length <= mostWords && !isBroad(tag);

/**
 * The tags to suggest for a new note: those of the person's that fit it or, when none does, up to two new ones.
 * `decided` holds the tags applied to the note, declined for it or removed from it, and `offered` the new tags on offer
 * when the first of those was decided. No tag in `removedTags`, those the person took off all their notes, is made again,
 * nor a near-copy of one. Returns the new tags to remember as offered too.
 */
export function tagsToSuggest({
  suggested,
  knownTags,
  removedTags,
  noteTags,
  decided,
  offered,
}: {
  suggested: { tags: string[]; newTags: string[] };
  knownTags: string[];
  removedTags: string[];
  noteTags: string[];
  decided: string[];
  offered: string[];
}): { tags: string[]; offered: string[] } {
  const settled = [...noteTags, ...decided].map(foldedTag);
  const before = settled.length > 0 ? offered : [];

  const fitting = suggested.tags.filter((tag) => knownTags.includes(tag));
  if (fitting.length > 0) return { tags: fitting, offered: before };

  const named = suggested.newTags.map(written).filter((tag) => words(tag).length > 0);
  // A new tag the note was just given is known too, and must not stand in for the other offered with it.
  const others = knownTags.filter((tag) => !before.includes(foldedTag(tag)));
  const owned = named.flatMap((tag) => others.find((other) => isSameWord(tag, other)) ?? []);
  if (owned.length > 0) return { tags: owned, offered: before };

  const wanted = named.filter((tag) => !removedTags.some((removed) => isNearCopyOf(tag, removed)));

  // Any tag but those offered means the person's own tags fit the note, or that they tagged it themselves.
  if (settled.length > 0) {
    const onlyOffered = settled.every((tag) => before.includes(tag));
    return { tags: onlyOffered ? wanted.filter((tag) => before.includes(tag)) : [], offered: before };
  }

  const made = wanted
    .filter((tag) => canBeMade(tag) && !others.some((other) => isSpelledAlmostAs(tag, other)))
    .reduce<string[]>((kept, tag) => (kept.some((other) => isNearCopyOf(tag, other)) ? kept : [...kept, tag]), [])
    .slice(0, mostNewTags);
  return { tags: made, offered: made };
}

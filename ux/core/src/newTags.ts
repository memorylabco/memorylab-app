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

/** The tag without the case, Latin accents, spaces and punctuation one word can be written with. */
const letters = (tag: string) =>
  foldedTag(tag)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/[\s\-_/.'’#]+/g, '');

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

const isBroad = (tag: string) => tag.split(' ').every((word) => broad.some((other) => isSameWord(word, other)));

const written = (tag: string) => tag.trim().replace(/^#+/, '').trim().replace(/\s+/g, ' ').toLowerCase();

const isUsable = (tag: string) =>
  letters(tag) !== '' && [...tag].length <= mostCharacters && tag.split(' ').length <= mostWords && !isBroad(tag);

/**
 * The tags to suggest for a new note: those of the person's that fit it or, when none does, up to two new ones.
 * `decided` holds the tags applied to the note, declined for it or removed from it.
 */
export function tagsToSuggest({
  suggested,
  knownTags,
  noteTags,
  decided,
}: {
  suggested: { tags: string[]; newTags: string[] };
  knownTags: string[];
  noteTags: string[];
  decided: string[];
}): string[] {
  const fitting = suggested.tags.filter((tag) => knownTags.includes(tag));
  if (fitting.length > 0) return fitting;

  const usable = suggested.newTags.map(written).filter(isUsable);
  // A new tag the note was just given is known too, and must not stand in for the others suggested with it.
  const others = knownTags.filter((tag) => !noteTags.includes(tag));
  const owned = usable.flatMap((tag) => others.find((other) => isSameWord(tag, other)) ?? []);
  if (owned.length > 0) return owned;

  const made = usable
    .filter((tag) => !others.some((other) => isSpelledAlmostAs(tag, other)))
    .reduce<string[]>((kept, tag) => (kept.some((other) => isSameWord(tag, other) || isSpelledAlmostAs(tag, other)) ? kept : [...kept, tag]), [])
    .slice(0, mostNewTags);
  const isMade = (tag: string) => made.includes(foldedTag(tag));
  // Any other tag means the person's own tags fit, or that the note has had its new tags.
  return [...noteTags, ...decided].every(isMade) ? made : [];
}

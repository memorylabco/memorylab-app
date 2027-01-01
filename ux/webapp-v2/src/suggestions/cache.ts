import { hasLeft } from '../account/left';

/** The deck the AI suggested for a note, or null for none, and the hash of the note's text it was asked about. */
export type CachedSuggestion = { hash: string; deckId: string | null };

type Cache = Record<string, CachedSuggestion>;

const prefix = 'memorylab-deck-suggestions/';
export { prefix as suggestionPrefix };
const keyOf = (userId: string) => `${prefix}${encodeURIComponent(userId)}`;

// localStorage throws where site data is blocked, and every note is then asked about on each open.
function attempt<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

export function readSuggestions(userId: string): Cache {
  const raw = attempt(() => localStorage.getItem(keyOf(userId)));
  const cache = raw ? attempt(() => JSON.parse(raw) as unknown) : undefined;
  return cache && typeof cache === 'object' ? (cache as Cache) : {};
}

/** Keeps the suggestion, and forgets those of notes no longer in `keep`, which have left Ungrouped. */
export function saveSuggestion(userId: string, noteId: string, suggestion: CachedSuggestion, keep: ReadonlySet<string>) {
  if (hasLeft(userId)) return;
  const cache = Object.fromEntries(Object.entries(readSuggestions(userId)).filter(([id]) => keep.has(id)));
  cache[noteId] = suggestion;
  attempt(() => localStorage.setItem(keyOf(userId), JSON.stringify(cache)));
}

/** Forgets every deck suggestion kept for the user, as sign-out must. */
export function clearDeckSuggestions(userId: string) {
  attempt(() => localStorage.removeItem(keyOf(userId)));
}

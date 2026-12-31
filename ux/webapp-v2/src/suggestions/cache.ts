import { hasLeft } from '../account/left';
import type { NoteText } from './suggestDeck';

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

/** cyrb53: a fast 53-bit hash, enough to tell an edited note from the one asked about. */
export function hashOf({ title, content }: NoteText): string {
  const text = `${title}\u0000${content}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ char, 2654435761);
    h2 = Math.imul(h2 ^ char, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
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

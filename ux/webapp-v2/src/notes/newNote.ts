export const newNotePath = (deckId?: string) => (deckId === undefined ? '/notes/new' : `/notes/new?deck=${encodeURIComponent(deckId)}`);

/** Draws the screen before the browser hands over the next key, which would otherwise go to the screen being left. */
export const newNoteOptions = { flushSync: true };

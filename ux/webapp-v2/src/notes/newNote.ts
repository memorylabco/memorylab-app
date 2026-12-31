export const newNotePath = (deckId?: string) => (deckId === undefined ? '/notes/new' : `/notes/new?deck=${encodeURIComponent(deckId)}`);

/** The state of a visit to a note just created with only a title, whose text is written next. */
export const toWrite = { toWrite: true };

export const isToWrite = (state: unknown) => (state as Partial<typeof toWrite> | null)?.toWrite === true;

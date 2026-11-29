// An archived deck's notes are kept but don't come up for revision.
export function outsideArchivedDecks<T extends { topicId?: string | null }>(
  notes: T[],
  archivedDecks: { id: string }[],
): T[] {
  const paused = new Set(archivedDecks.map((deck) => deck.id));
  return notes.filter((note) => !note.topicId || !paused.has(note.topicId));
}

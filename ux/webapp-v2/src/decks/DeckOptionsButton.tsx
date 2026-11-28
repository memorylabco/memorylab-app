/** Deck options' place on the deck's screen, which waits until the deck options dialog is built. */
export function DeckOptionsButton(_: { deckId: string }) {
  return (
    <button type="button" className="deck-button deck-options" aria-label="Deck options" title="Deck options" disabled>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="5" cy="12" r="1.8" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="19" cy="12" r="1.8" />
      </svg>
    </button>
  );
}

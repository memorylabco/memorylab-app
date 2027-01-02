import { clozeOf, flashcardOf } from '@memorylab/core';
import { useRef, useState } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { CloseIcon } from 'webapp-v2/src/components/icons';
import { ToggleGroup } from 'webapp-v2/src/components/ToggleGroup';
import { CardFields } from 'webapp-v2/src/notes/details/CardFields';
import { canSaveCard, emptyCard, type CardKind, type Cloze, type Flashcard } from 'webapp-v2/src/notes/details/fields';
import { useFollowing } from '../following/useFollowing';
import { listDecks, newTries, saveWritten } from '../saving/contentApi';
import { DeckPicker } from '../saving/DeckPicker';
import type { Deck, Draft, PageSelection } from '../saving/draft';
import { Quote } from '../saving/Quote';
import { contentOf, titleOf } from './noteText';
import './writing.css';

const kinds = [
  { value: 'flashcard', label: 'Flashcard' },
  { value: 'cloze', label: 'Cloze' },
] as const;

type Cards = { flashcard: Flashcard; cloze: Cloze };
const noCards = (): Cards => ({ flashcard: emptyCard('flashcard') as Flashcard, cloze: emptyCard('cloze') as Cloze });

/** A note to write by hand, which starts from what is selected on the page. */
export function WriteNote({ account, onSaved }: { account: string; onSaved: (note: Draft) => void }) {
  const [page, setPage] = useState<PageSelection | null>(null);
  const [words, setWords] = useState('');
  const [deck, setDeck] = useState<Deck | null>(null);
  // The kind of card the person is writing, if any. What they wrote of the other kind stays until the note is saved.
  const [kind, setKind] = useState<CardKind | null>(null);
  const [cards, setCards] = useState(noCards);
  const [state, setState] = useState<'writing' | 'saving' | 'failed'>('writing');
  const tries = useRef(newTries());

  const hasWritten = words.trim() !== '' || kind !== null;
  // The quote last taken off or saved, which is still selected on its page.
  const doneWith = useRef<PageSelection | null>(null);
  const latest = useRef({ hasWritten, state, everyTab: false });
  const { site, everyTab, followEveryTab, followOneTab } = useFollowing((selected, found) => {
    if (latest.current.state === 'saving') return;
    if (found) {
      const isDoneWith = selected.selection === doneWith.current?.selection && selected.url === doneWith.current.url;
      // Going to a tab isn't asking for what was left selected there.
      if (isDoneWith || (latest.current.everyTab && latest.current.hasWritten)) return;
    }
    if (selected.selection) setPage(selected);
    // A click on the page shouldn't take away what they are writing about.
    else if (!latest.current.hasWritten) setPage(null);
  });
  latest.current = { hasWritten, state, everyTab };

  const removeQuote = () => {
    if (page) doneWith.current = page;
    setPage(null);
  };

  const ready = kind ? canSaveCard(kind, cards[kind]) : page !== null || words.trim() !== '';

  const save = async () => {
    const card = kind ? { [kind]: cards[kind] } : {};
    const note: Omit<Draft, 'id'> = {
      createdAt: Date.now(),
      captureMethod: 'written',
      ...(page ? { page } : {}),
      title: titleOf(words, page?.selection, card),
      explanation: words.trim(),
      content: contentOf(words, page ? { text: page.selection, url: page.url } : undefined),
      deck,
      flashcard: flashcardOf(card),
      cloze: clozeOf(card),
    };
    setState('saving');
    let saved: Draft;
    try {
      saved = await saveWritten(account, note, tries.current);
    } catch {
      return setState('failed');
    }
    tries.current = newTries();
    removeQuote();
    setWords('');
    setKind(null);
    setCards(noCards());
    setState('writing');
    onSaved(saved);
  };

  return (
    <section className="write" aria-labelledby="write-heading">
      <h1 id="write-heading" className="write-heading">
        Write a note
      </h1>
      <p className="write-following">
        {site && <span className="write-dot" aria-hidden="true" />}
        {!site
          ? 'Press the Memory Lab icon on a page to start from what you select there.'
          : page
            ? `Following what you select on ${site}`
            : `Select text on ${site} to start from it.`}
      </p>
      {page && (
        <div className="write-quote">
          <Quote text={page.selection} />
          <Button variant="ghost" size="sm" iconOnly aria-label="Remove the quote" disabled={state === 'saving'} onClick={removeQuote}>
            <CloseIcon size={14} />
          </Button>
        </div>
      )}
      <fieldset className="write-fields" disabled={state === 'saving'}>
        <label className="note-card-field">
          <span className="note-card-label">{page ? 'Your own words (optional)' : 'Note'}</span>
          <textarea
            className="note-card-input"
            rows={page ? 2 : 3}
            placeholder={page ? 'Why it matters, or where you met it' : undefined}
            value={words}
            onChange={(event) => setWords(event.target.value)}
          />
        </label>
        <div className="write-choices">
          <DeckPicker deck={deck} list={() => listDecks(account)} disabled={state === 'saving'} onChoose={setDeck} />
          <button type="button" className="home-link" onClick={() => setKind(kind ? null : 'flashcard')}>
            {kind ? 'Let Memory Lab draft it' : 'Write the card myself'}
          </button>
        </div>
        {kind && (
          <div className="write-card">
            <div className="write-card-top">
              <strong>Your card</strong>
              <ToggleGroup aria-label="Card kind" options={kinds} value={kind} onValueChange={setKind} />
            </div>
            <CardFields key={kind} kind={kind} card={cards[kind]} autoFocus onChange={(card) => setCards({ ...cards, [kind]: card })} />
          </div>
        )}
      </fieldset>
      {state === 'failed' && (
        <p className="saved-failed" role="alert">
          Memory Lab couldn’t save this. Check your connection, then save again.
        </p>
      )}
      <Button variant="primary" size="lg" disabled={!ready || state === 'saving'} onClick={() => void save()}>
        {state === 'saving' ? 'Saving…' : 'Save'}
      </Button>
      <p className="saved-hint">
        {kind ? 'Your card is kept exactly as you write it.' : 'Memory Lab drafts an exercise for revision unless you write the card yourself.'}
      </p>
      <div className="write-tabs">
        <span>{everyTab ? 'Following every tab.' : 'Only this tab. Chrome asks once if you turn on every tab.'}</span>
        <Button size="sm" onClick={everyTab ? followOneTab : followEveryTab}>
          {everyTab ? 'Follow one tab' : 'Follow every tab'}
        </Button>
      </div>
    </section>
  );
}

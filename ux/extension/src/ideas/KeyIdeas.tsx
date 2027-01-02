import { flashcardOf } from '@memorylab/core';
import { useEffect, useState } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { listed, NoteList } from '../home/NoteList';
import { findKeyIdeas, Refused, saveNotes } from '../saving/contentApi';
import type { Draft } from '../saving/draft';
import { SavedStatus } from '../saving/SavedStatus';
import { readPage, type PageText } from './readPage';
import './ideas.css';

const reasons = {
  unreadable: 'Press the Memory Lab icon on this page, then try again. Memory Lab can’t read PDFs or Chrome’s own pages.',
  tooLittleText: 'This page has too little text to find key ideas in.',
  none: 'Memory Lab found no key ideas on this page.',
  page_refused: 'Memory Lab can’t suggest ideas from this page.',
  ai_off: 'AI is off in your settings, so Memory Lab can’t read this page for ideas.',
};

type Reason = keyof typeof reasons;
type Found = { is: 'reading' } | { is: 'failed' } | { is: 'without'; reason: Reason } | { is: 'found'; page: PageText; ideas: Draft[] };

async function find(account: string, signal: AbortSignal): Promise<Found> {
  const page = await readPage();
  if (!page) return { is: 'without', reason: 'unreadable' };
  if (!page.text) return { is: 'without', reason: 'tooLittleText' };
  try {
    const { ideas, tooLittleText } = await findKeyIdeas(account, page, signal);
    if (ideas.length > 0) return { is: 'found', page, ideas };
    return { is: 'without', reason: tooLittleText ? 'tooLittleText' : 'none' };
  } catch (error) {
    const code = error instanceof Refused ? error.code : undefined;
    return code === 'page_refused' || code === 'ai_off' ? { is: 'without', reason: code } : { is: 'failed' };
  }
}

/** The key ideas of the page in front, read as this opens, to tick and save. */
export function KeyIdeas({ account, onSaved, onClose }: { account: string; onSaved: (notes: Draft[]) => void; onClose: () => void }) {
  const [found, setFound] = useState<Found>({ is: 'reading' });
  const [tries, setTries] = useState(1);
  useEffect(() => {
    const controller = new AbortController();
    setFound({ is: 'reading' });
    void find(account, controller.signal).then((next) => {
      if (!controller.signal.aborted) setFound(next);
    });
    return () => controller.abort();
  }, [account, tries]);

  if (found.is === 'found') return <Ideas account={account} {...found} onSaved={onSaved} onClose={onClose} />;
  return (
    <section className="ideas" aria-labelledby="ideas-heading">
      <h1 id="ideas-heading" className="ideas-heading">
        Key ideas from this page
      </h1>
      <p className="ideas-message" role="status">
        {found.is === 'reading' && 'Reading the page…'}
        {found.is === 'failed' && 'Memory Lab couldn’t find the key ideas. Check your connection, then try again.'}
        {found.is === 'without' && reasons[found.reason]}
      </p>
      <div className="ideas-actions">
        {found.is === 'failed' && (
          <Button variant="primary" onClick={() => setTries(tries + 1)}>
            Try again
          </Button>
        )}
        <Button onClick={onClose}>{found.is === 'reading' ? 'Not now' : 'Back'}</Button>
      </div>
    </section>
  );
}

const notes = (count: number) => `${count} ${count === 1 ? 'note' : 'notes'}`;

function Ideas({
  account,
  page,
  ideas,
  onSaved,
  onClose,
}: {
  account: string;
  page: PageText;
  ideas: Draft[];
  onSaved: (notes: Draft[]) => void;
  onClose: () => void;
}) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [state, setState] = useState<'picking' | 'saving' | 'failed' | 'saved'>('picking');
  const picked = ideas.filter(({ id }) => ticked.includes(id));
  const host = page.url && new URL(page.url).host;
  const deck = ideas[0]?.deck;

  const save = async () => {
    setState('saving');
    try {
      await saveNotes(account, picked);
    } catch {
      return setState('failed');
    }
    setState('saved');
    onSaved(picked);
  };

  if (state === 'saved') {
    return (
      <>
        <SavedStatus title={`Saved ${notes(picked.length)}${deck ? ` to ${deck.title}` : ''}`} host={host} />
        <NoteList notes={picked.map(listed)} />
        <p className="saved-hint">Each has an exercise drafted for revision. Open one to change it.</p>
        <button className="home-link saved-close" onClick={onClose}>
          Write a note
        </button>
      </>
    );
  }

  return (
    <section className="ideas" aria-labelledby="ideas-heading">
      <div>
        <h1 id="ideas-heading" className="ideas-heading">
          Key ideas from this page
        </h1>
        <p className="ideas-page">{[page.pageTitle, host].filter(Boolean).join(' · ')}</p>
      </div>
      <fieldset className="ideas-list" aria-label="Ideas to save" disabled={state === 'saving'}>
        {ideas.map((idea) => (
          <label key={idea.id} className="ideas-idea">
            <input
              type="checkbox"
              checked={ticked.includes(idea.id)}
              onChange={({ target }) => setTicked(target.checked ? [...ticked, idea.id] : ticked.filter((id) => id !== idea.id))}
            />
            <span className="ideas-text">
              <strong>{idea.title}</strong>
              <span>{idea.explanation}</span>
              <small>{flashcardOf(idea) ? 'with a flashcard' : 'with a cloze'}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="saved-hint">Each one you tick becomes a note linked to this page, with an exercise drafted for revision.</p>
      {state === 'failed' && (
        <p className="saved-failed" role="alert">
          Memory Lab couldn’t save them. Check your connection, then save again.
        </p>
      )}
      <div className="ideas-actions">
        <Button size="lg" disabled={state === 'saving'} onClick={onClose}>
          Not now
        </Button>
        <Button variant="primary" size="lg" className="ideas-save" disabled={picked.length === 0 || state === 'saving'} onClick={() => void save()}>
          {state === 'saving' ? 'Saving…' : picked.length === 0 ? 'Save' : `Save ${notes(picked.length)}`}
        </Button>
      </div>
    </section>
  );
}

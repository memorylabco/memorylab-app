import { clozeOf, flashcardOf, untouchedDraft } from '@memorylab/core';
import { useEffect, useState } from 'react';
import { Button } from 'webapp-v2/src/components/Button';
import { CheckIcon } from 'webapp-v2/src/components/icons';
import { changeNote, draftExercise, listDecks, redraft } from './contentApi';
import type { Draft } from './draft';
import { endSave, updateSave, type PendingSave } from './pending';
import { Quote } from './Quote';
import { SavedNote } from './SavedNote';
import { problemWith, type useSaves } from './useSaves';
import './saving.css';

type Saving = ReturnType<typeof useSaves>;

/** The selections being saved, and the note last saved. */
export function Saves({ account, saves: { saving, saved, changed, close } }: { account: string; saves: Saving }) {
  return (
    <>
      {saving.toReversed().map((save) => (
        <section key={save.id} className="saved-note" aria-label="Saving">
          <Quote text={save.page.selection} />
          <p className="saved-hint" role="status">
            Writing the note…
          </p>
        </section>
      ))}
      {saved && saving.length === 0 && <Saved key={saved.id} account={account} note={saved} onChanged={changed} onClose={close} />}
    </>
  );
}

/** The selections that couldn't be saved. */
export const StoppedSaves = ({ stopped }: Pick<Saving, 'stopped'>) => stopped.toReversed().map((save) => <Stopped key={save.id} save={save} />);

/** Whether the AI is still drafting the exercise of a note the person wrote without one. Nobody is told when it can't. */
function useExerciseDraft(account: string, note: Draft, onDrafted: (id: string, fields: Partial<Draft>) => void) {
  const [drafting, setDrafting] = useState(note.written === true && !flashcardOf(note) && !clozeOf(note));
  useEffect(() => {
    if (!drafting) return;
    draftExercise(account, note)
      .then((fields) => fields && onDrafted(note.id, fields))
      .catch(() => {})
      .finally(() => setDrafting(false));
  }, []);
  return drafting;
}

function aboutNote({ written, explanation }: Draft, exercise: 'drafting' | 'drafted' | 'own' | 'none') {
  const note = written
    ? ''
    : explanation
      ? 'Memory Lab wrote the note from your selection and the paragraph around it. '
      : 'Memory Lab saved this as you selected it, without an explanation. ';
  const exercises = {
    drafting: 'Memory Lab is drafting an exercise for it.',
    drafted: written ? 'You wrote the note; Memory Lab drafted the exercise. It is kept unless you change it.' : 'The exercise is kept unless you change it.',
    own: 'Your card is kept exactly as you wrote it.',
    none: 'With no exercise, you revise it by recalling the note.',
  };
  return note + exercises[exercise];
}

function Saved({
  account,
  note,
  onChanged,
  onClose,
}: {
  account: string;
  note: Draft;
  onChanged: (id: string, fields: Partial<Draft>) => void;
  onClose: () => void;
}) {
  const host = note.page?.url && new URL(note.page.url).host;
  const drafting = useExerciseDraft(account, note, onChanged);
  const hasExercise = !!(flashcardOf(note) ?? clozeOf(note));
  return (
    <>
      <div className="saved-status">
        <span className="saved-check">
          <CheckIcon size={14} />
        </span>
        <div className="saved-where" role="status">
          <strong>{note.deck ? `Saved to ${note.deck.title}` : 'Saved'}</strong>
          {host && <span>From {host}</span>}
        </div>
        <a className="saved-open" href={`${import.meta.env.VITE_WEB_APP_URL}/notes/${note.id}`} target="_blank" rel="noreferrer">
          Open
        </a>
      </div>
      <SavedNote
        note={note}
        decks={() => listDecks(account)}
        rewrite={(kind, signal) => redraft(account, note, kind, signal)}
        onChange={(fields) =>
          changeNote(account, note, fields).then(
            () => {
              onChanged(note.id, fields);
              return true;
            },
            () => false,
          )
        }
      />
      <p className="saved-hint">
        {aboutNote(note, drafting ? 'drafting' : !hasExercise ? 'none' : untouchedDraft(note) ? 'drafted' : 'own')}
      </p>
      <button className="home-link saved-close" onClick={onClose}>
        Write a note
      </button>
    </>
  );
}

const problems = {
  nothing: 'Memory Lab found no selected text here. Select some text, then right-click it and choose Save to Memory Lab.',
  'too long': 'That’s too long for one note. Select up to 8,000 characters and save again.',
};

function Stopped({ save }: { save: PendingSave }) {
  const problem = problemWith(save.page);
  return (
    <section className="saved-note" aria-label="Not saved">
      {problem ? (
        <p className="saved-explanation" role="alert">
          {problems[problem]}
        </p>
      ) : (
        <>
          <p className="saved-failed" role="alert">
            Memory Lab couldn’t save this. Check your connection, then try again.
          </p>
          <Quote text={save.page.selection} />
        </>
      )}
      <div className="saved-actions">
        {!problem && (
          <Button variant="primary" onClick={() => void updateSave(save.id, { failed: false, askedAt: Date.now() })}>
            Retry
          </Button>
        )}
        <Button onClick={() => void endSave(save.id)}>Dismiss</Button>
      </div>
    </section>
  );
}

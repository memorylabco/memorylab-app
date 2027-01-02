import { useState } from 'react';
import type { Draft } from '../saving/draft';
import { SavedNote } from '../saving/SavedNote';
import { endPractice } from './practice';

const flashcard = {
  front: 'How many hearts does an octopus have?',
  back: 'Three: two for the gills and one for the rest of the body',
  hint: '',
};

const written: Draft = {
  id: 'practice',
  createdAt: 0,
  captureMethod: 'selection',
  title: 'Octopuses have three hearts',
  explanation: 'Two pump blood through the gills; the third pumps it through the rest of the body.',
  content: '',
  deck: null,
  flashcard,
  draftedCard: { flashcard },
};

/** The welcome tab's practice save: a note written in advance, which is saved nowhere. */
export function PracticeNote() {
  const [note, setNote] = useState(written);
  return (
    <>
      <p className="saved-hint">This one is a practice; nothing is saved or sent.</p>
      <SavedNote
        label="Practice note"
        note={note}
        onChange={async (fields) => {
          setNote((shown) => ({ ...shown, ...fields }));
          return 'saved';
        }}
      />
      <button className="home-link saved-close" onClick={endPractice}>
        Done
      </button>
    </>
  );
}

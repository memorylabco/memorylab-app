import { Formatted } from '../../revision/Formatted';
import type { CardKind, Cloze, Flashcard } from './fields';

/** A card's text as revision shows it, with a cloze's blanks filled in. */
export function CardText({ kind, card }: { kind: CardKind; card: Flashcard | Cloze }) {
  if (kind === 'flashcard') {
    const { front, back } = card as Flashcard;
    return (
      <>
        <Formatted markdown={front} className="note-card-front" />
        <Formatted markdown={back} className="note-card-back" />
      </>
    );
  }
  const { title, text } = card as Cloze;
  return (
    <>
      {title && <Formatted markdown={title} className="note-card-front" />}
      <Formatted markdown={text} className="note-card-cloze" blank={(answer) => <mark className="note-card-blank">{answer}</mark>} />
    </>
  );
}

import { clozeParts } from '../../revision/revision';
import type { CardKind, Cloze, Flashcard } from './fields';

export function CardText({ kind, card }: { kind: CardKind; card: Flashcard | Cloze }) {
  if (kind === 'flashcard') {
    const { front, back } = card as Flashcard;
    return (
      <>
        <span className="note-card-front">{front}</span>
        <span className="note-card-back">{back}</span>
      </>
    );
  }
  const { title, text } = card as Cloze;
  return (
    <>
      {title && <span className="note-card-front">{title}</span>}
      <span className="note-card-cloze">
        {clozeParts(text).map((part, at) =>
          'answer' in part ? (
            <mark key={at} className="note-card-blank">
              {part.answer}
            </mark>
          ) : (
            <span key={at}>{part.text}</span>
          ),
        )}
      </span>
    </>
  );
}

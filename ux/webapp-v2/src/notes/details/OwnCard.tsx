import { Button } from '../../components/Button';
import { CardText } from './CardText';
import type { CardKind, Cloze, Flashcard } from './fields';

/** A card the person wrote or changed. */
export function OwnCard({ kind, card, disabled, onEdit }: { kind: CardKind; card: Flashcard | Cloze; disabled: boolean; onEdit: () => void }) {
  return (
    <div className="note-card">
      <div className="note-card-top">
        <span className="note-card-kind">{kind === 'flashcard' ? 'Flashcard' : 'Cloze'}</span>
        <Button variant="ghost" size="sm" aria-label={`Edit ${kind}`} disabled={disabled} onClick={onEdit}>
          Edit
        </Button>
      </div>
      <CardText kind={kind} card={card} />
    </div>
  );
}

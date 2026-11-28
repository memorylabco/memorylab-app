import type { ContentDocument } from '@memorylab/core';
import { useState, type ReactNode } from 'react';

import { Button } from '../../components/Button';
import { ChevronDownIcon, OfflineIcon } from '../../components/icons';
import { Popover } from '../../components/Popover';
import { useOnline } from '../../frame/frameData';
import { useQuery } from '../../storage/StorageProvider';
import { clozeParts } from '../../revision/revision';
import { CardForm } from './CardForm';
import { DeckChoices, deckChoices, Swatch, TagChoices, ungrouped } from './choices';
import {
  clozeOf,
  flashcardOf,
  storedCard,
  tagsOf,
  withTag,
  type CardKind,
  type Cloze,
  type Flashcard,
} from './fields';
import { useNoteDetails } from './useNoteDetails';
import './NoteDetails.css';

type Change = (fields: Partial<ContentDocument>) => Promise<boolean>;

type Props = {
  userId: string;
  id: string;
  /** A new note takes details only once the editor has created it. */
  isNew: boolean;
  /** Where the AI's suggestions go, beside what the user picked; they wait for a connection. */
  suggestions?: { details?: ReactNode; cards?: ReactNode };
};

/** The note's deck, tags and cards, each saved on its own as it changes. */
export function NoteDetails({ userId, id, isNew, suggestions }: Props) {
  const online = useOnline();
  const { note, change, failed } = useNoteDetails(userId, id);
  const { data: decks } = useQuery('decks', userId);
  const { data: topics } = useQuery('topics', userId);
  const { data: knownTags } = useQuery('tags', userId);
  const ready = decks && topics && knownTags && (note || isNew);
  const disabled = !note;

  return (
    <aside className="note-details" aria-label="Note details">
      {!online && (
        <div className="note-offline">
          <OfflineIcon className="note-offline-icon" size={20} />
          <span className="note-offline-text">
            <strong>You’re offline</strong>
            <span>
              AI suggestions are paused. Pick the deck and tags yourself, and write cards by hand. Everything is saved
              here and syncs when you’re back.
            </span>
          </span>
        </div>
      )}
      {ready && (
        <>
          <section className="note-panel" aria-labelledby={`${id}-details`}>
            <h2 id={`${id}-details`} className="note-panel-heading">
              Details
            </h2>
            <div className="note-panel-field">
              <span className="note-panel-label">Deck</span>
              <DeckPicker note={note} decks={decks} topics={topics} disabled={disabled} change={change} />
            </div>
            <div className="note-panel-field">
              <span className="note-panel-label">Tags</span>
              <Tags note={note} knownTags={knownTags} disabled={disabled} change={change} />
            </div>
            {online && suggestions?.details}
          </section>
          <Cards
            note={note}
            disabled={disabled}
            change={change}
            suggestions={online ? suggestions?.cards : undefined}
          />
          {failed && (
            <p className="note-panel-failed" role="alert">
              Memory Lab couldn’t save that change. Try again.
            </p>
          )}
        </>
      )}
    </aside>
  );
}

function DeckPicker({
  note,
  decks,
  topics,
  disabled,
  change,
}: {
  note: ContentDocument | undefined;
  decks: ContentDocument[];
  topics: ContentDocument[];
  disabled: boolean;
  change: Change;
}) {
  const [open, setOpen] = useState(false);
  const choices = deckChoices(decks, topics);
  const current = choices.find((choice) => choice.id !== null && choice.id === note?.topicId) ?? ungrouped;

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      title="Deck"
      align="start"
      trigger={
        <button type="button" className="note-deck" aria-label={`Deck: ${current.title}`} disabled={disabled}>
          <Swatch color={current.color} />
          <span>{current.title}</span>
          <ChevronDownIcon size={14} />
        </button>
      }
    >
      <DeckChoices
        choices={choices}
        onChoose={(choice) => {
          setOpen(false);
          if (choice.id !== (note?.topicId ?? null)) change({ topicId: choice.id });
        }}
      />
    </Popover>
  );
}

function Tags({
  note,
  knownTags,
  disabled,
  change,
}: {
  note: ContentDocument | undefined;
  knownTags: string[];
  disabled: boolean;
  change: Change;
}) {
  const [open, setOpen] = useState(false);
  const tags = tagsOf(note);

  const add = (tag: string) => {
    setOpen(false);
    const next = withTag(tags, tag);
    if (next !== tags) change({ tags: next });
  };

  return (
    <div className="note-tags">
      {tags.map((tag) => (
        <span key={tag} className="note-tag">
          #{tag}
          <button
            type="button"
            className="note-tag-remove"
            aria-label={`Remove tag ${tag}`}
            disabled={disabled}
            onClick={() => change({ tags: tags.filter((kept) => kept !== tag) })}
          >
            ×
          </button>
        </span>
      ))}
      <Popover
        open={open}
        onOpenChange={setOpen}
        title="Add tag"
        align="start"
        trigger={
          <button type="button" className="note-tag-add" disabled={disabled}>
            Add tag
          </button>
        }
      >
        <TagChoices knownTags={knownTags} taken={tags} takenMessage="The note has this tag." onChoose={add} />
      </Popover>
    </div>
  );
}

type Editing = { kind: CardKind; adding: boolean } | null;

function Cards({
  note,
  disabled,
  change,
  suggestions,
}: {
  note: ContentDocument | undefined;
  disabled: boolean;
  change: Change;
  suggestions?: ReactNode;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const cards = { flashcard: flashcardOf(note), cloze: clozeOf(note) };
  const count = Number(Boolean(cards.flashcard)) + Number(Boolean(cards.cloze));
  // The form stays open, and still, until its card is saved, so a refused save keeps what was written.
  const [saving, setSaving] = useState(false);
  const save = async (write: Promise<boolean>) => {
    setSaving(true);
    const saved = await write;
    setSaving(false);
    if (saved) setEditing(null);
  };
  // One form at a time, so opening another can't drop what this one holds.
  const busy = disabled || editing !== null;

  const form = (kind: CardKind) =>
    editing?.kind === kind && note ? (
      <CardForm
        kind={kind}
        card={editing.adding ? undefined : cards[kind]}
        saving={saving}
        onCancel={() => setEditing(null)}
        onSave={(card) => save(change(storedCard(note, kind, card)))}
        onRemove={editing.adding ? undefined : () => save(change({ [kind]: undefined }))}
      />
    ) : null;

  const shown = (kind: CardKind) => {
    const card = cards[kind];
    if (editing?.kind === kind) return form(kind);
    if (!card) return null;
    return (
      <div className="note-card">
        <div className="note-card-top">
          <span className="note-card-kind">{kind === 'flashcard' ? 'Flashcard' : 'Cloze'}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Edit ${kind}`}
            disabled={busy}
            onClick={() => setEditing({ kind, adding: false })}
          >
            Edit
          </Button>
        </div>
        {kind === 'flashcard' ? <FlashcardText card={card as Flashcard} /> : <ClozeText card={card as Cloze} />}
      </div>
    );
  };

  const addable = (['flashcard', 'cloze'] as const).filter((kind) => !cards[kind] && editing?.kind !== kind);

  return (
    <section className="note-panel" aria-labelledby={`${note?.id ?? 'new'}-cards`}>
      <h2 id={`${note?.id ?? 'new'}-cards`} className="note-panel-heading">
        Cards · {count}
      </h2>
      {shown('flashcard')}
      {shown('cloze')}
      {suggestions}
      {addable.length > 0 && (
        <div className="note-card-add">
          {addable.map((kind) => (
            <Button
              key={kind}
              aria-label={kind === 'flashcard' ? 'Add flashcard' : 'Add cloze'}
              disabled={busy}
              onClick={() => setEditing({ kind, adding: true })}
            >
              {kind === 'flashcard' ? '+ Flashcard' : '+ Cloze'}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}

function FlashcardText({ card }: { card: Flashcard }) {
  return (
    <>
      <span className="note-card-front">{card.front}</span>
      <span className="note-card-back">{card.back}</span>
    </>
  );
}

function ClozeText({ card }: { card: Cloze }) {
  return (
    <>
      {card.title && <span className="note-card-front">{card.title}</span>}
      <span className="note-card-cloze">
        {clozeParts(card.text).map((part, at) =>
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

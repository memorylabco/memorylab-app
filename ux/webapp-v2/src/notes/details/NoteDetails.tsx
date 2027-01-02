import {
  fileNewNote,
  nextReview,
  noteTitle,
  nothingSettled,
  sameTag,
  tagsOf,
  untouchedDraft,
  withTag,
  type ContentDocument,
  type NewNoteFiling,
  type SettledFiling,
} from '@memorylab/core';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

import { Button } from '../../components/Button';
import { ChevronDownIcon, OfflineIcon } from '../../components/icons';
import { Popover } from '../../components/Popover';
import { TurnOnAi } from '../../ai/AiOff';
import { useAi } from '../../ai/useAi';
import { useToday } from '../../revision/useToday';
import { useQuery } from '../../storage/StorageProvider';
import { NoteLinkIcon } from '../toolbarIcons';
import { forgetForm, keepForm, takeForm } from '../unsavedForms';
import { CardForm } from './CardForm';
import { archivedChoice, DeckChoices, deckChoices, Swatch, TagChoices, ungrouped, type DeckChoice } from './choices';
import { CardText } from './CardText';
import { DraftedCard } from './DraftedCard';
import { clozeOf, flashcardOf, storedCard, type CardKind, type Cloze, type Flashcard } from './fields';
import type { PanelSuggestions } from './suggestions';
import { NoteConnections } from './NoteConnections';
import { useNoteDetails } from './useNoteDetails';
import './NoteDetails.css';

type Change = (fields: Partial<ContentDocument>) => Promise<boolean>;

type Props = {
  userId: string;
  id: string;
  /** A new note takes details only once the editor has created it. */
  isNew: boolean;
  /** The deck a new note is created in, shown until it is. */
  deckId?: string;
  /** The AI's suggestions, applied, asked about or shown only while there is a connection. */
  suggestions?: PanelSuggestions;
};

/** The note's deck, tags and cards, each saved on its own as it changes. */
export function NoteDetails({ userId, id, isNew, deckId, suggestions }: Props) {
  const ai = useAi();
  const { note, change, failed } = useNoteDetails(userId, id);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const { data: decks } = useQuery('decks', userId);
  const { data: archivedDecks } = useQuery('archivedDecks', userId);
  const { today } = useToday();
  const { data: topics } = useQuery('topics', userId);
  const { data: knownTags } = useQuery('tags', userId);
  const ready = decks && archivedDecks && topics && knownTags && (note || isNew);
  const disabled = !note;
  const shown = ai === 'on' ? suggestions : undefined;
  const choices = decks && topics ? deckChoices(decks, topics) : [];
  const tags = tagsOf(note);
  const filing = useFiling(userId, note, change, choices, knownTags, shown, suggestions?.decided);
  const askedDeck = choices.find((choice) => choice.id !== null && choice.id === filing.ask.deckId);
  const links = shown?.links;
  const hasSuggestions = (links?.related.length ?? 0) > 0;

  return (
    <aside className="note-details" aria-label="Note details">
      {ai === 'off' && (
        <div className="note-offline">
          <span className="note-offline-text">
            <strong>AI is off, so it suggests nothing for your notes.</strong>
          </span>
          <TurnOnAi />
        </div>
      )}
      {ai === 'offline' && (
        <div className="note-offline">
          <OfflineIcon className="note-offline-icon" size={20} />
          <span className="note-offline-text">
            <strong>You’re offline</strong>
            <span>
              AI suggestions are paused. Pick the deck and tags yourself. Everything is saved here and syncs when
              you’re back.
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
              <DeckPicker note={note} newDeckId={deckId} choices={choices} archivedDecks={archivedDecks} disabled={disabled} change={change} onChosen={filing.chooseDeck} />
              {askedDeck && (
                <Ask
                  question={`Add to ${askedDeck.title}?`}
                  disabled={disabled}
                  onAdd={() => filing.addDeck(askedDeck.id!)}
                  onDecline={() => filing.settle({ deckIds: [askedDeck.id!] })}
                />
              )}
            </div>
            <div className="note-panel-field">
              <span className="note-panel-label">Tags</span>
              <Tags
                note={note}
                knownTags={knownTags}
                disabled={disabled}
                change={change}
                onRemoved={(tag) => filing.settle({ tags: [tag] })}
              />
              {filing.ask.tags.map((tag) => (
                <Ask
                  key={tag}
                  question={knownTags.includes(tag) ? `Tag it #${tag}?` : `Tag it #${tag}, a new tag?`}
                  disabled={disabled}
                  onAdd={() => filing.addTag(tag)}
                  onDecline={() => filing.settle({ tags: [tag] })}
                />
              ))}
            </div>
            {links && (links.linked.length > 0 || links.related.length > 0) && (
              <div className="note-panel-field">
                <span className="note-panel-label">Linked notes</span>
                <div className="note-tags">
                  {links.linked.map((linked) => (
                    <Link key={linked.id} to={`/notes/${linked.id}`} className="note-linked">
                      <NoteLinkIcon size={14} />
                      {linked.title}
                    </Link>
                  ))}
                  {links.related.map((related) => (
                    <button
                      key={related.id}
                      type="button"
                      className="note-suggestion"
                      aria-label={`Link ${related.title}`}
                      disabled={disabled}
                      onClick={() => links.onLink(related)}
                    >
                      + {related.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {hasSuggestions && (
              <span className="note-panel-hint">Dashed items are AI suggestions. Click one to add it.</span>
            )}
          </section>
          {note && (
            <NoteConnections userId={userId} id={id} title={noteTitle(note)} onFailed={setConnectionFailed} />
          )}
          <Cards
            userId={userId}
            id={id}
            note={note}
            review={note && nextReview(note, today, archivedDecks?.some((deck) => deck.id === note.topicId) ?? false)}
            disabled={disabled}
            change={change}
            drafting={suggestions?.cards}
          />
          {(failed || connectionFailed) && (
            <p className="note-panel-failed" role="alert">
              Memory Lab couldn’t save that change. Try again.
            </p>
          )}
        </>
      )}
    </aside>
  );
}

/**
 * The deck and tags the AI suggests for a new note, applied under Autopilot and asked about under Copilot. A deck or
 * tag Autopilot applied, or the person declined or removed, is never offered again, nor a deck once the person picks one.
 */
function useFiling(
  userId: string,
  note: ContentDocument | undefined,
  change: Change,
  choices: DeckChoice[],
  knownTags: string[] | undefined,
  shown: PanelSuggestions | undefined,
  decided: PanelSuggestions['decided'],
) {
  const { data: mode } = useQuery('aiMode', userId);
  const { data: removedTags } = useQuery('removedTags', userId);
  const [deckChosen, setDeckChosen] = useState(false);
  const [settled, setSettled] = useState(nothingSettled);
  // The effect can run again before the state it set is rendered.
  const settledNow = useRef(settled);
  const tags = tagsOf(note);
  const suggestedDeck = choices.find((choice) => choice.id !== null && choice.id === shown?.deckId)?.id ?? null;
  const filing: NewNoteFiling =
    mode && note && knownTags && removedTags
      ? fileNewNote({
          mode,
          suggested: { deckId: suggestedDeck, tags: shown?.tags ?? [], newTags: shown?.newTags ?? [] },
          note: { deckId: typeof note.topicId === 'string' && note.topicId ? note.topicId : null, tags },
          deckChosen,
          settled,
          knownTags,
          removedTags,
        })
      : { apply: { tags: [] }, ask: { tags: [] }, newTags: settled.newTags };

  const settle = (more: Partial<Pick<SettledFiling, 'deckIds' | 'tags'>>) => {
    const { deckIds, tags } = settledNow.current;
    settledNow.current = {
      deckIds: [...deckIds, ...(more.deckIds ?? [])],
      tags: [...tags, ...(more.tags ?? [])],
      newTags: filing.newTags,
    };
    setSettled(settledNow.current);
    if (decided) decided.current.settled = settledNow.current;
  };

  const applying = filing.apply;
  const applyingKey = JSON.stringify(applying);
  useEffect(() => {
    const deckId = applying.deckId && !settledNow.current.deckIds.includes(applying.deckId) ? applying.deckId : undefined;
    const added = applying.tags.filter((tag) => !settledNow.current.tags.some((kept) => sameTag(kept, tag)));
    if (!deckId && added.length === 0) return;
    settle({ deckIds: deckId ? [deckId] : [], tags: added });
    void change({ ...(deckId ? { topicId: deckId } : {}), ...(added.length > 0 ? { tags: [...tags, ...added] } : {}) });
  }, [applyingKey]);

  return {
    ask: filing.ask,
    settle,
    chooseDeck: () => {
      setDeckChosen(true);
      if (decided) decided.current.deckChosen = true;
    },
    // Not settled, so one that fails to save is asked about again.
    addDeck(deckId: string) {
      void change({ topicId: deckId });
    },
    addTag(tag: string) {
      settle({});
      void change({ tags: withTag(tags, tag) });
    },
  };
}

/** One suggestion asked about, which the person adds or declines. */
function Ask({
  question,
  disabled,
  onAdd,
  onDecline,
}: {
  question: string;
  disabled: boolean;
  onAdd: () => void;
  onDecline: () => void;
}) {
  return (
    <div role="group" aria-label={question} className="note-ask">
      <span className="note-ask-question">{question}</span>
      <span className="note-ask-actions">
        <Button size="sm" variant="primary" disabled={disabled} onClick={onAdd}>
          Add
        </Button>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={onDecline}>
          Not now
        </Button>
      </span>
    </div>
  );
}

function DeckPicker({
  note,
  newDeckId,
  choices,
  archivedDecks,
  disabled,
  change,
  onChosen,
}: {
  note: ContentDocument | undefined;
  newDeckId: string | undefined;
  choices: DeckChoice[];
  /** Not offered to move to, but shown as the note's deck while it is in one. */
  archivedDecks: ContentDocument[];
  disabled: boolean;
  change: Change;
  onChosen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const deckId = note ? note.topicId : newDeckId;
  const archived = archivedDecks.find((deck) => deck.id === deckId);
  const current =
    choices.find((choice) => choice.id !== null && choice.id === deckId) ??
    (archived ? archivedChoice(archived) : ungrouped);

  return (
    <div className="note-deck-row">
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
            onChosen();
            if (choice.id !== (note?.topicId ?? null)) change({ topicId: choice.id });
          }}
        />
      </Popover>
    </div>
  );
}

function Tags({
  note,
  knownTags,
  disabled,
  change,
  onRemoved,
}: {
  note: ContentDocument | undefined;
  knownTags: string[];
  disabled: boolean;
  change: Change;
  onRemoved: (tag: string) => void;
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
            onClick={() => {
              onRemoved(tag);
              change({ tags: tags.filter((kept) => kept !== tag) });
            }}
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

type Editing = { kind: CardKind; adding: boolean; left?: Flashcard | Cloze } | null;

type LeftCard = { kind: CardKind; card: Flashcard | Cloze };

function Cards({
  userId,
  id,
  note,
  review,
  disabled,
  change,
  drafting,
}: {
  userId: string;
  id: string;
  note: ContentDocument | undefined;
  review: string | undefined;
  disabled: boolean;
  change: Change;
  drafting: PanelSuggestions['cards'];
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const setWriting = drafting?.setWriting;
  const writing = editing !== null;
  useEffect(() => setWriting?.(writing), [setWriting, writing]);
  const cards = { flashcard: flashcardOf(note), cloze: clozeOf(note) };
  const drafted = note && untouchedDraft(note);
  const stored = useRef(cards);
  stored.current = cards;
  useEffect(() => {
    let current = true;
    void takeForm(userId, id, 'card').then((taken) => {
      if (!current || !taken) return;
      const { kind, card } = taken as LeftCard;
      // A page can close after its card is saved but before it hears so.
      if (JSON.stringify(card) === JSON.stringify(stored.current[kind])) return forgetForm(userId, id, 'card');
      setEditing((open) => open ?? { kind, adding: !stored.current[kind], left: card });
    });
    return () => {
      current = false;
    };
  }, [userId, id]);
  const close = () => {
    forgetForm(userId, id, 'card');
    setEditing(null);
  };
  const count = Number(Boolean(cards.flashcard)) + Number(Boolean(cards.cloze));
  // The form stays open, and still, until its card is saved, so a refused save keeps what was written.
  const [saving, setSaving] = useState(false);
  const save = async (write: Promise<boolean>) => {
    setSaving(true);
    const saved = await write;
    setSaving(false);
    if (saved) close();
  };
  // One form at a time, so opening another can't drop what this one holds.
  const busy = disabled || editing !== null;

  const form = (kind: CardKind) => {
    if (editing?.kind !== kind || !note) return null;
    return (
      <CardForm
        kind={kind}
        card={editing.adding ? undefined : cards[kind]}
        left={editing.left}
        saving={saving}
        onEdit={(card) => keepForm(userId, id, 'card', { kind, card } satisfies LeftCard)}
        onCancel={close}
        onSave={(card) => save(change(storedCard(note, kind, card)))}
        onRemove={editing.adding ? undefined : () => save(change({ [kind]: undefined }))}
      />
    );
  };

  const shown = (kind: CardKind) => {
    const card = cards[kind];
    if (editing?.kind === kind) return form(kind);
    if (!card || drafted === kind) return null;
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
        <CardText kind={kind} card={card} />
      </div>
    );
  };

  const addable = (['flashcard', 'cloze'] as const).filter((kind) => !cards[kind] && editing?.kind !== kind);

  return (
    <section className="note-panel" aria-labelledby={`${note?.id ?? 'new'}-cards`}>
      <div className="note-panel-heading-row">
        <h2 id={`${note?.id ?? 'new'}-cards`} className="note-panel-heading">
          Cards · {count}
        </h2>
        {review && <span className="note-next-review">{review}</span>}
      </div>
      {shown('flashcard')}
      {shown('cloze')}
      {note && drafted && editing?.kind !== drafted && (
        <DraftedCard
          userId={userId}
          note={note}
          kind={drafted}
          disabled={busy}
          onEdit={() => setEditing({ kind: drafted, adding: false })}
          onRemove={() => void change({ [drafted]: undefined })}
          onChoose={drafting?.choose}
        />
      )}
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

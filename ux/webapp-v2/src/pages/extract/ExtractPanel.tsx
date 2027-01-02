import { deckColor } from '@memorylab/core';
import type { SavedFromPage } from '@memorylab/storage';
import { useId, useState } from 'react';
import { Link } from 'react-router';

import { TurnOnAi } from '../../ai/AiOff';
import { useAi } from '../../ai/useAi';
import { AlertDialog, AlertDialogClose } from '../../components/AlertDialog';
import { Button } from '../../components/Button';
import { OfflineIcon } from '../../components/icons';
import { ConnectionCard, useRemoveConnection } from '../../notes/details/NoteConnections';
import { Swatch } from '../../notes/details/choices';
import { useQuery } from '../../storage/StorageProvider';
import { savable, type Extraction, type KeptDraft } from './useExtraction';
import '../../notes/details/NoteDetails.css';
import './Extract.css';

const CONNECTIONS_SHOWN = 5;

const notes = (count: number) => (count === 1 ? '1 note' : `${count} notes`);

/** The AI's drafts of notes from the page, and the notes already saved from it. */
export function ExtractPanel({
  userId,
  pageId,
  extraction,
  pageText,
}: {
  userId: string;
  pageId: string;
  extraction: Extraction;
  pageText: () => string;
}) {
  const off = useAi() === 'off';
  const { state, online, saving, saveFailed } = extraction;
  const headingId = useId();
  const drafted = state === 'extracting' ? null : extraction.drafted;
  const drafts = drafted?.drafts ?? [];
  const left = extraction.drafted?.drafts.length ?? 0;
  const { data: saved } = useQuery('notesFromPage', userId, pageId);

  return (
    <aside className="note-details" aria-label="Notes from this page">
      {off && (
        <div className="note-offline">
          <span className="note-offline-text">
            <strong>AI is off, so it can’t extract notes.</strong>
          </span>
          <TurnOnAi />
        </div>
      )}
      {!online && !off && (
        <div className="note-offline">
          <OfflineIcon className="note-offline-icon" size={20} />
          <span className="note-offline-text">
            <strong>Extracting notes needs a connection.</strong>
            <span>It comes back on its own when you’re online. Drafts you have still save here.</span>
          </span>
        </div>
      )}
      <section className="note-panel" aria-labelledby={headingId}>
        {drafted ? (
          <div className="extract-heading">
            <h2 id={headingId} className="note-panel-heading">
              {notes(drafts.length)} from {drafted.from === 'selection' ? 'your selection' : 'this page'}
            </h2>
            <span className="extract-hint">AI drafts. Save the ones you want to revise.</span>
          </div>
        ) : (
          <div className="extract-heading">
            <h2 id={headingId} className="note-panel-heading">
              Extract notes
            </h2>
            <span className="extract-hint">
              Select text on the page and choose Extract notes, or extract from the whole page.
            </span>
          </div>
        )}
        {state === 'extracting' && (
          <p role="status" className="extract-message">
            Extracting notes…
          </p>
        )}
        {state === 'nothing' && <p className="extract-message">The AI found nothing to make a note of here.</p>}
        {state === 'failed' && (
          <p role="alert" className="note-panel-failed">
            The AI couldn’t extract notes. Try again.
          </p>
        )}
        {state === 'stopped' && (
          <p className="extract-message">You went offline, so the AI stopped. Extract again once you’re back.</p>
        )}
        {drafts.map((draft) => (
          <DraftCard key={draft.id} draft={draft} extraction={extraction} />
        ))}
        {saveFailed && (
          <p role="alert" className="note-panel-failed">
            Memory Lab couldn’t save {drafts.length === 1 ? 'this note' : 'these notes'}. Try again.
          </p>
        )}
        {drafts.length > 1 && (
          <Button
            variant="accent"
            size="lg"
            disabled={saving || !drafts.some(savable)}
            onClick={() => extraction.save(drafts.map((draft) => draft.id))}
          >
            {drafts.length === 2 ? 'Save both' : `Save all ${drafts.length}`}
          </Button>
        )}
        <Button
          variant={drafted ? 'ghost' : 'secondary'}
          disabled={!online || !extraction.ready || state === 'extracting'}
          onClick={() => extraction.extract(pageText(), 'page')}
        >
          Extract from the whole page
        </Button>
      </section>
      <AlertDialog
        title="Replace your drafts?"
        description={`${left === 1 ? '1 draft isn’t' : `${left} drafts aren’t`} saved yet. New drafts replace ${left === 1 ? 'it' : 'them'}, with any changes you made.`}
        open={extraction.asking}
        onOpenChange={(open) => !open && extraction.answer(false)}
        actions={
          <>
            <AlertDialogClose>Keep drafts</AlertDialogClose>
            <Button variant="danger" size="lg" onClick={() => extraction.answer(true)}>
              Replace drafts
            </Button>
          </>
        }
      />
      <SavedFromThisPage userId={userId} saved={saved} />
      <ConnectsToWhatYouRead userId={userId} saved={saved} />
    </aside>
  );
}

function DraftCard({ draft, extraction }: { draft: KeptDraft; extraction: Extraction }) {
  const [editing, setEditing] = useState(false);
  const deck = extraction.deckOf(draft);

  return (
    <article className="extract-draft" data-kept-text aria-label={draft.title || 'Untitled draft'}>
      {editing ? (
        <>
          <label className="note-card-field">
            <span className="note-card-label">Title</span>
            <input
              className="note-card-input"
              disabled={extraction.saving}
              value={draft.title}
              autoFocus
              onChange={(event) => extraction.change(draft.id, { title: event.target.value, content: draft.content })}
            />
          </label>
          <label className="note-card-field">
            <span className="note-card-label">Note</span>
            <textarea
              className="note-card-input"
              rows={4}
              disabled={extraction.saving}
              value={draft.content}
              onChange={(event) => extraction.change(draft.id, { title: draft.title, content: event.target.value })}
            />
          </label>
        </>
      ) : (
        <>
          <span className="extract-draft-title">{draft.title}</span>
          <span className="extract-draft-body">{draft.content}</span>
        </>
      )}
      {deck ? (
        <span className="extract-draft-deck">
          <Swatch color={deck.color} />
          <span>{deck.title} · suggested</span>
        </span>
      ) : (
        extraction.suggesting(draft) && <span className="extract-draft-deck">Suggesting a deck…</span>
      )}
      <div className="extract-draft-actions">
        <Button
          variant="primary"
          size="sm"
          disabled={extraction.saving || !savable(draft)}
          onClick={() => extraction.save([draft.id])}
        >
          Save note
        </Button>
        <Button size="sm" disabled={extraction.saving || draft.submitted} onClick={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Edit'}
        </Button>
        <Button variant="ghost" size="sm" disabled={extraction.saving} onClick={() => extraction.discard(draft.id)}>
          Discard
        </Button>
      </div>
    </article>
  );
}

const kindsOf = (note: SavedFromPage) => {
  const kinds = [note.flashcard ? 'Flashcard' : '', note.cloze ? 'Cloze' : ''].filter(Boolean);
  return kinds.length > 0 ? kinds.join(' · ') : 'No cards';
};

const titleOf = (note: SavedFromPage) =>
  typeof note.title === 'string' && note.title.trim() ? note.title : 'Untitled note';

function SavedFromThisPage({ userId, saved }: { userId: string; saved: SavedFromPage[] | undefined }) {
  const headingId = useId();
  const { data: decks } = useQuery('decks', userId);
  if (!saved || saved.length === 0) return null;
  const deckOf = new Map(decks?.map((deck) => [deck.id, deck]));
  const listed = [...saved].sort((a, b) => titleOf(a).localeCompare(titleOf(b)) || a.id.localeCompare(b.id));

  return (
    <section className="note-panel extract-saved" aria-labelledby={headingId}>
      <h2 id={headingId} className="note-panel-heading">
        Already saved from this page · {saved.length}
      </h2>
      <ul>
        {listed.map((note) => {
          const deck = typeof note.topicId === 'string' ? deckOf.get(note.topicId) : undefined;
          return (
            <li key={note.id}>
              <Link to={`/notes/${note.id}`} className="extract-saved-note">
                <span
                  className="extract-saved-swatch"
                  style={deck ? { backgroundColor: deckColor(deck) } : undefined}
                  aria-hidden="true"
                />
                <span className="extract-saved-title">{titleOf(note)}</span>
                <span className="extract-saved-kinds">{kindsOf(note)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The surest connections from the notes saved from the page to notes from other sources, left out while there are none. */
function ConnectsToWhatYouRead({ userId, saved }: { userId: string; saved: SavedFromPage[] | undefined }) {
  const headingId = useId();
  const removeConnection = useRemoveConnection(userId);
  const [removeFailed, setRemoveFailed] = useState(false);
  const { data: connections } = useQuery('readingConnections', userId, saved?.map((note) => note.id) ?? []);
  const shown = connections?.slice(0, CONNECTIONS_SHOWN) ?? [];
  if (shown.length === 0) return null;
  const titles = new Map(saved?.map((note) => [note.id, titleOf(note)]));
  const remove = (connection: { id: string; title: string }) => {
    setRemoveFailed(false);
    removeConnection(connection).catch(() => setRemoveFailed(true));
  };

  return (
    <section className="note-panel" aria-labelledby={headingId}>
      <h2 id={headingId} className="note-panel-heading">
        Connects to what you read
      </h2>
      <ul className="note-connections" aria-label="Connections">
        {shown.map((connection) => (
          <ConnectionCard
            key={connection.id}
            connection={connection}
            title={titles.get(connection.captureNoteId) ?? 'Untitled note'}
            onRemove={() => remove(connection)}
          />
        ))}
      </ul>
      {removeFailed && (
        <p role="alert" className="note-panel-failed">
          Memory Lab couldn’t remove this connection. Try again.
        </p>
      )}
    </section>
  );
}

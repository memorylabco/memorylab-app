import { connectionSentence, fold, holdsWords, RELATION_NAMES, searchTerms } from '@memorylab/core';
import { findRelatedNotes, type ConnectionCandidate, type ListedConnection } from '@memorylab/storage';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { useAuth } from '../../auth/AuthProvider';
import { authorisedFetch } from '../../auth/authorisedFetch';
import { contentApiUrl } from '../../auth/config';
import { Combobox } from '../../components/Combobox';
import { Popover } from '../../components/Popover';
import { useToast } from '../../components/Toast';
import { useOnline } from '../../frame/frameData';
import { titleMatches } from '../../linkPicker/notes';
import { useQuery, useStorage } from '../../storage/StorageProvider';
import { NoteLinkIcon } from '../toolbarIcons';

const BY_TITLE = 8;

type Props = {
  userId: string;
  id: string;
  /** The note's own title, as its connections' sentences name it. */
  title: string;
  onFailed: (failed: boolean) => void;
};

/** The note's applied connections, each with its type and reason, which a person can remove or add to. */
export function NoteConnections({ userId, id, title, onFailed }: Props) {
  const storage = useStorage();
  const removeConnection = useRemoveConnection(userId);
  const { data: listed } = useQuery('listedConnections', userId, id);
  const [open, setOpen] = useState(false);

  const write = (done: Promise<unknown>) => {
    onFailed(false);
    done.catch(() => onFailed(true));
  };
  const connect = (other: ConnectionCandidate) => {
    setOpen(false);
    write(storage.write('saveConnection', userId, { fromNoteId: id, toNoteId: other.id }));
  };

  return (
    <section className="note-panel" aria-labelledby={`${id}-connections`}>
      <h2 id={`${id}-connections`} className="note-panel-heading">
        Connections · {listed?.length ?? 0}
      </h2>
      <ul className="note-connections" aria-label="Connections">
        {listed?.map((connection) => (
          <ConnectionCard
            key={connection.id}
            connection={connection}
            title={title}
            onRemove={() => write(removeConnection(connection))}
          />
        ))}
      </ul>
      <Popover
        open={open}
        onOpenChange={setOpen}
        title="Connect a note"
        align="start"
        trigger={
          <button type="button" className="note-tag-add">
            Connect a note
          </button>
        }
      >
        <Candidates userId={userId} id={id} listed={listed} onChoose={connect} />
      </Popover>
    </section>
  );
}

/** Removes a connection and offers Undo, which puts it back as it was. Resolves once it is removed. */
export function useRemoveConnection(userId: string) {
  const storage = useStorage();
  const toast = useToast();
  const restore = (id: string) =>
    storage
      .write('restoreConnection', userId, id)
      .catch(() => toast.show({ title: 'Memory Lab couldn’t bring the connection back. Try again.' }));
  return (connection: { id: string; title: string }) =>
    storage.write('removeConnection', userId, connection.id).then(() =>
      toast.show({
        title: (
          <>
            Removed the connection to <strong>{connection.title}</strong>
          </>
        ),
        action: { label: 'Undo', onClick: () => void restore(connection.id) },
      }),
    );
}

/** A connection to open the note at its other end from, and to remove; `title` is the note at this end. */
export function ConnectionCard({
  connection,
  title,
  onRemove,
}: {
  connection: ListedConnection;
  title: string;
  onRemove: () => void;
}) {
  const { relation } = connection;
  const fromHere = connection.fromNoteId !== connection.noteId;
  return (
    <li className="note-card note-connection">
      <div className="note-card-top">
        <span className="note-card-kind">{relation ? RELATION_NAMES[relation] : 'Linked'}</span>
        <button
          type="button"
          className="note-tag-remove"
          aria-label={`Remove connection to ${connection.title}`}
          onClick={onRemove}
        >
          ×
        </button>
      </div>
      <Link to={`/notes/${connection.noteId}`} className="note-linked note-connection-note">
        <NoteLinkIcon size={14} />
        {connection.title}
      </Link>
      {relation && (
        <p className="note-card-front">
          {fromHere ? connectionSentence(title, relation, connection.title) : connectionSentence(connection.title, relation, title)}
        </p>
      )}
      {connection.reason && <p className="note-card-back">{connection.reason}</p>}
    </li>
  );
}

/** The note's nearest notes in meaning on the content API but those excluded, while online, or none where it finds none. */
function useRelated(userId: string, id: string, exclude: string[] | undefined): string[] {
  const { user } = useAuth();
  const online = useOnline();
  const [found, setFound] = useState<string[]>([]);
  const asker = online && user?.id === userId ? user : undefined;
  // Asked once each time the picker opens, once the notes to exclude are known.
  const [excluded, setExcluded] = useState(exclude);
  if (excluded === undefined && exclude !== undefined) setExcluded(exclude);

  useEffect(() => {
    if (!asker || !excluded) return;
    const controller = new AbortController();
    findRelatedNotes(authorisedFetch(contentApiUrl, asker.idToken), { noteId: id, exclude: excluded }, controller.signal).then(
      (notes) => setFound(notes.map((note) => note.id)),
      () => setFound([]),
    );
    return () => controller.abort();
  }, [asker, id, excluded]);

  return asker ? found : [];
}

function Candidates({
  userId,
  id,
  listed,
  onChoose,
}: {
  userId: string;
  id: string;
  /** Undefined until read. */
  listed: ListedConnection[] | undefined;
  onChoose: (note: ConnectionCandidate) => void;
}) {
  const [query, setQuery] = useState('');
  const related = useRelated(
    userId,
    id,
    listed?.map((connection) => connection.noteId),
  );
  const { data: notes } = useQuery('allNotes', userId);
  const { data: byMeaning } = useQuery('connectionCandidates', userId, id, related);
  const terms = searchTerms(query, fold);
  const meaning = (byMeaning ?? []).filter((note) => holdsWords(fold(note.title), terms));
  const shown = new Set(meaning.map((note) => note.id));
  const matches = notes ? titleMatches(notes, query, BY_TITLE + (listed?.length ?? 0) + 1 + shown.size).map((note) => note.id) : [];
  const { data: byTitle } = useQuery('connectionCandidates', userId, id, matches);
  // Until the matches are read, the last read is of what was typed before.
  const current = new Set(matches);
  const titled = (byTitle ?? []).filter((note) => current.has(note.id) && !shown.has(note.id)).slice(0, BY_TITLE);

  const linked = new Set([id, ...(listed ?? []).map((connection) => connection.noteId)]);
  // The matches are read before the notes they name, so a match still to show isn't none.
  const none = notes !== undefined && listed !== undefined && matches.every((match) => linked.has(match));

  return (
    <Combobox
      label="Find a note"
      placeholder="Find a note"
      inline
      autoFocus
      groups={[
        { label: 'Related by meaning', items: meaning },
        { label: 'Notes', items: titled },
      ]}
      itemKey={(note) => note.id}
      itemLabel={(note) => note.title}
      filter={null}
      query={query}
      onQueryChange={setQuery}
      empty={none && (query.trim() ? 'No notes match' : 'No other notes to connect.')}
      onChoose={onChoose}
    />
  );
}

import { connectionGraph, groupByDeck, type GraphNode, type Scope } from '@memorylab/core';
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import { useAi } from '../ai/useAi';
import { useAuth } from '../auth/AuthProvider';
import { AlertDialog, AlertDialogClose } from '../components/AlertDialog';
import { Button } from '../components/Button';
import { SearchIcon } from '../components/icons';
import { Select, type SelectItem } from '../components/Select';
import { Switch } from '../components/Switch';
import { useFrameData, type DeckGroup } from '../frame/frameData';
import { useVisit, useVisitState } from '../frame/visits';
import { toWrite } from '../notes/newNote';
import { useQuery, useStorage } from '../storage/StorageProvider';
import { ConnectionsGraph } from './ConnectionsGraph';
import './Connections.css';

const everything = 'all';

function scopes(groups: DeckGroup[]): SelectItem<string>[] {
  return [
    { value: everything, label: 'All notes' },
    ...groups.flatMap((group) => {
      const topic = group.path.join(' › ');
      return [
        ...(group.topicId === null ? [] : [{ value: `topic:${group.topicId}`, label: `${topic} · All decks` }]),
        ...group.decks.map((deck) => ({ value: `deck:${deck.id}`, label: topic ? `${topic} › ${deck.title}` : deck.title })),
      ];
    }),
  ];
}

function scopeOf(value: string, groups: DeckGroup[]): Scope {
  const [kind, id] = [value.slice(0, value.indexOf(':')), value.slice(value.indexOf(':') + 1)];
  if (kind === 'deck') return { deckId: id };
  const group = groups.find((each) => each.topicId === id);
  return kind === 'topic' && group ? { topicId: id, deckIds: group.decks.map((deck) => deck.id) } : null;
}

export function Connections() {
  const userId = useAuth().user?.id ?? '';
  const navigate = useNavigate();
  const visit = useVisit();
  const { deckGroups, read } = useFrameData();
  const { data, error } = useQuery('graphContent', userId);
  const ai = useAi();
  const [scope, setScope] = useVisitState('connections-scope', everything);
  const [search, setSearch] = useVisitState('connections-search', '');
  const [orphans, setOrphans] = useVisitState('connections-orphans', true);
  const [writing, setWriting] = useState<GraphNode | null>(null);
  const items = scopes(deckGroups);
  const chosen = items.some((item) => item.value === scope) ? scope : everything;

  // The frame's deck groups are new on every render.
  const narrowed = JSON.stringify(scopeOf(chosen, deckGroups));
  const graph = useMemo(
    () => connectionGraph(data ?? { notes: [], connections: [] }, { scope: JSON.parse(narrowed) as Scope, search, orphans }),
    [data, narrowed, search, orphans],
  );
  const grouping = useMemo(() => groupByDeck(graph, data?.decks ?? []), [graph, data]);

  const typed = search.trim();
  let empty = 'No connections to display';
  if (typed) empty = `Nothing matches “${typed}”`;
  if (data?.notes.length === 0) 
    empty =
      ai === 'off'
        ? 'Your notes and the links between them show here.'
        : 'Your notes and their connections show here. Write a note, and AI links it to related ones.';
  const open = (node: GraphNode) => (node.unwritten ? setWriting(node) : navigate(`/notes/${node.id}`));

  return (
    <div className="connections">
      <div className="connections-header">
        <div className="connections-heading">
          <h1>Connections</h1>
          <p>How your notes link to each other</p>
        </div>
        <div className="connections-filters">
          <label className="connections-search">
            <SearchIcon size={16} />
            <span className="ml-visually-hidden">Find a note</span>
            <input type="search" placeholder="Find a note" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <Select label="Topic or deck" hideLabel items={items} value={chosen} onValueChange={setScope} />
          <div className="connections-orphans">
            <Switch label="Show orphans" checked={orphans} onCheckedChange={setOrphans} />
          </div>
        </div>
      </div>
      {error && (
        <p role="alert" className="connections-error">
          Memory Lab couldn’t read your notes. {error.message}
        </p>
      )}
      {data && (read || scope === everything) && <ConnectionsGraph key={visit?.id} graph={graph} grouping={grouping} empty={empty} onOpen={open} />}
      {writing && <WriteNote userId={userId} title={writing.title} onClose={() => setWriting(null)} />}
    </div>
  );
}

function WriteNote({ userId, title, onClose }: { userId: string; title: string; onClose: () => void }) {
  const storage = useStorage();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);

  const write = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setFailed(false);
    const id = crypto.randomUUID();
    try {
      await storage.write('writeLinkedNote', userId, id, title);
      navigate(`/notes/${id}`, { state: toWrite });
    } catch {
      setFailed(true);
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!next && !sending.current) onClose();
      }}
      title={`Write ${title}?`}
      description={`It’s linked from your notes but not written yet. Memory Lab creates it and links those notes to it.`}
      actions={
        <>
          <AlertDialogClose disabled={busy}>Cancel</AlertDialogClose>
          <Button variant="primary" size="lg" disabled={busy} onClick={() => void write()}>
            Write it
          </Button>
        </>
      }
    >
      {failed && (
        <p role="alert" className="connections-error">
          Memory Lab couldn’t create {title}. Nothing was changed. Try again.
        </p>
      )}
    </AlertDialog>
  );
}

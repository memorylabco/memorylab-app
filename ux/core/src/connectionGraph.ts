import type { Connection, ConnectionRelation } from './connections';
import { fold } from './fold';
import { holdsWords, searchTerms } from './search';

/** A note as the graph reads it. */
export type GraphNote = {
  id: string;
  title: string;
  /** Its deck, or a topic it sits in directly. */
  deckId: string | null;
  color?: string;
  /** The titles its `[[title]]` links name, for notes not written yet. */
  unwritten: string[];
};

/** A deck, or a topic, which notes can sit in directly. */
export type GraphDeck = { id: string; title: string; color?: string; topic: boolean };

/** The notes not archived or deleted, the connections, which the graph draws only between those notes, and the decks. */
export type GraphContent = { notes: GraphNote[]; connections: Connection[]; decks: GraphDeck[] };

/** The notes the graph is narrowed to: a deck's, or a topic's, which holds its decks' notes. */
export type Scope = { deckId: string } | { topicId: string; deckIds: string[] } | null;

export type GraphNode = {
  id: string;
  title: string;
  /** Its deck, or a topic it sits in directly. */
  deckId: string | null;
  color?: string;
  /** A note a `[[title]]` link names that hasn't been written. */
  unwritten: boolean;
  /** The titles of the notes it is linked to, in order. */
  linked: string[];
};

/** A line between two notes: a connection, read from `source` to `target`, or a link to a note not written yet. */
export type GraphLink = { id: string; source: string; target: string; relation: ConnectionRelation | null; reason: string | null };

export type Graph = { nodes: GraphNode[]; links: GraphLink[] };

export type GraphOptions = { scope: Scope; search: string; orphans: boolean };

const unwrittenId = (title: string) => `unwritten:${title}`;

function inScope(note: GraphNote, scope: Scope) {
  if (!scope) return true;
  if ('deckId' in scope) return note.deckId === scope.deckId;
  return note.deckId !== null && (note.deckId === scope.topicId || scope.deckIds.includes(note.deckId));
}

/**
 * The notes in scope and the lines between them: each applied connection, and each link to a note not written yet,
 * one line for each pair. Without `orphans`, notes with no line are left out. A search keeps the notes whose titles
 * hold its every word, with the notes they are linked to.
 */
export function connectionGraph({ notes, connections }: Pick<GraphContent, 'notes' | 'connections'>, { scope, search, orphans }: GraphOptions): Graph {
  const scoped = notes.filter((note) => inScope(note, scope));
  const nodes = new Map<string, Omit<GraphNode, 'linked'>>(
    scoped.map((note) => [note.id, { id: note.id, title: note.title, deckId: note.deckId, ...(note.color ? { color: note.color } : {}), unwritten: false }]),
  );
  const ids = new Set(nodes.keys());
  const pairs = new Map<string, GraphLink>();
  const neighbours = new Map<string, Set<string>>();
  const join = (link: GraphLink) => {
    const { source: a, target: b } = link;
    if (a === b) return;
    const key = a < b ? `${a}\0${b}` : `${b}\0${a}`;
    if (pairs.has(key)) return;
    pairs.set(key, link);
    neighbours.set(a, (neighbours.get(a) ?? new Set()).add(b));
    neighbours.set(b, (neighbours.get(b) ?? new Set()).add(a));
  };
  for (const each of connections) {
    if (each.state !== 'applied' || !ids.has(each.fromNoteId) || !ids.has(each.toNoteId)) continue;
    join({ id: each.id, source: each.fromNoteId, target: each.toNoteId, relation: each.relation, reason: each.reason });
  }
  for (const note of scoped) {
    for (const title of note.unwritten) {
      const id = unwrittenId(title);
      if (ids.has(id)) continue;
      if (!nodes.has(id)) nodes.set(id, { id, title, deckId: null, unwritten: true });
      join({ id: `${note.id}\0${id}`, source: note.id, target: id, relation: null, reason: null });
    }
  }

  let shown = [...nodes.values()].filter((node) => orphans || neighbours.has(node.id));
  const terms = searchTerms(search, fold);
  if (terms.phrase) {
    const kept = new Set<string>();
    for (const node of shown) {
      if (!holdsWords(fold(node.title), terms)) continue;
      kept.add(node.id);
      for (const id of neighbours.get(node.id) ?? []) kept.add(id);
    }
    shown = shown.filter((node) => kept.has(node.id));
  }

  const kept = new Set(shown.map((node) => node.id));
  return {
    nodes: shown.map((node) => ({
      ...node,
      linked: [...(neighbours.get(node.id) ?? [])]
        .filter((id) => kept.has(id))
        .map((id) => nodes.get(id)!.title)
        .sort((a, b) => a.localeCompare(b)),
    })),
    links: [...pairs.values()].filter((link) => kept.has(link.source) && kept.has(link.target)),
  };
}

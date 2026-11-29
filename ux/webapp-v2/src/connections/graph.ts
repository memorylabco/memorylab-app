import { fold } from '../linkPicker/notes';
import type { ConnectionNote } from './connectionsContent';

/** The notes the graph is narrowed to: a deck's, or a topic's, which holds its decks' notes. */
export type Scope = { deckId: string } | { topicId: string; deckIds: string[] } | null;

export type GraphNode = {
  id: string;
  title: string;
  color?: string;
  /** A note a `[[title]]` link names that hasn't been written. */
  unwritten: boolean;
  /** The titles of the notes it links to or is linked from, in order. */
  linked: string[];
};

export type GraphLink = { source: string; target: string };

export type Graph = { nodes: GraphNode[]; links: GraphLink[] };

export type GraphOptions = { scope: Scope; search: string; orphans: boolean };

const unwrittenId = (title: string) => `unwritten:${title}`;

function inScope(note: ConnectionNote, scope: Scope) {
  if (!scope) return true;
  if ('deckId' in scope) return note.deckId === scope.deckId;
  return note.deckId !== null && (note.deckId === scope.topicId || scope.deckIds.includes(note.deckId));
}

/**
 * The notes in scope and the links between them, one link for each pair whichever way it points. A link to a note
 * out of scope is left out. Without `orphans`, notes with no link are too. A search keeps the notes whose titles hold
 * it, with the notes they link to.
 */
export function connectionGraph(notes: ConnectionNote[], { scope, search, orphans }: GraphOptions): Graph {
  const scoped = notes.filter((note) => inScope(note, scope));
  const ids = new Set(scoped.map((note) => note.id));
  const nodes = new Map<string, Omit<GraphNode, 'linked'>>(
    scoped.map((note) => [note.id, { id: note.id, title: note.title, ...(note.color ? { color: note.color } : {}), unwritten: false }]),
  );
  const pairs = new Map<string, GraphLink>();
  const neighbours = new Map<string, Set<string>>();
  const join = (a: string, b: string) => {
    if (a === b) return;
    const key = a < b ? `${a}\0${b}` : `${b}\0${a}`;
    if (!pairs.has(key)) pairs.set(key, { source: a, target: b });
    neighbours.set(a, (neighbours.get(a) ?? new Set()).add(b));
    neighbours.set(b, (neighbours.get(b) ?? new Set()).add(a));
  };
  for (const note of scoped) {
    for (const target of note.links) if (ids.has(target)) join(note.id, target);
    for (const title of note.unwritten) {
      const id = unwrittenId(title);
      if (ids.has(id)) continue;
      if (!nodes.has(id)) nodes.set(id, { id, title, unwritten: true });
      join(note.id, id);
    }
  }

  let shown = [...nodes.values()].filter((node) => orphans || neighbours.has(node.id));
  const wanted = fold(search.trim());
  if (wanted) {
    const kept = new Set<string>();
    for (const node of shown) {
      if (!fold(node.title).includes(wanted)) continue;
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

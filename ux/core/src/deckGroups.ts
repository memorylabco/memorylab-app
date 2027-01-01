import { forceCollide, forceSimulation } from 'd3-force';

import type { Graph, GraphDeck } from './connectionGraph';
import type { Point } from './graphScene';

/** The graph's notes in a deck, directly in a topic, or in no deck. */
export type DeckGroup = {
  id: string;
  kind: 'deck' | 'topic' | 'none';
  title: string;
  color?: string;
  noteIds: string[];
  /** The titles of the groups its notes are connected to, in order. */
  linked: string[];
};

/** The connections between the notes of two groups, either way. */
export type DeckLink = { source: string; target: string; connections: number };

export type Grouping = { groups: DeckGroup[]; links: DeckLink[] };

const noDeck = 'no-deck';

/** Groups a graph's notes by deck, the largest group first. Notes not written yet are in none. */
export function groupByDeck(graph: Graph, decks: readonly GraphDeck[]): Grouping {
  const known = new Map(decks.map((deck) => [deck.id, deck]));
  const groups = new Map<string, DeckGroup>();
  const groupOf = new Map<string, string>();
  for (const node of graph.nodes) {
    if (node.unwritten) continue;
    const deck = node.deckId === null ? undefined : known.get(node.deckId);
    const id = deck?.id ?? noDeck;
    groupOf.set(node.id, id);
    const group = groups.get(id);
    if (group) group.noteIds.push(node.id);
    else {
      const named = deck
        ? { kind: deck.topic ? ('topic' as const) : ('deck' as const), title: deck.title, ...(deck.color ? { color: deck.color } : {}) }
        : { kind: 'none' as const, title: 'Not in a deck' };
      groups.set(id, { id, ...named, noteIds: [node.id], linked: [] });
    }
  }

  const links = new Map<string, DeckLink>();
  for (const { source, target } of graph.links) {
    const [a, b] = [groupOf.get(source), groupOf.get(target)];
    if (a === undefined || b === undefined || a === b) continue;
    const [from, to] = a < b ? [a, b] : [b, a];
    const key = `${from}\0${to}`;
    const link = links.get(key);
    if (link) link.connections++;
    else {
      links.set(key, { source: from, target: to, connections: 1 });
      groups.get(from)!.linked.push(groups.get(to)!.title);
      groups.get(to)!.linked.push(groups.get(from)!.title);
    }
  }
  for (const group of groups.values()) group.linked.sort((a, b) => a.localeCompare(b));
  return {
    groups: [...groups.values()].sort((a, b) => b.noteIds.length - a.noteIds.length || a.title.localeCompare(b.title)),
    links: [...links.values()],
  };
}

export type PlacedDeck = Point & { radius: number };

const steps = 40;
// In the graph's units, which zoomed all the way out are a tenth of a screen point. A few notes cover too little ground
// there for their decks to be seen apart.
const leastReach = 300;
const leastRadius = 50;

/**
 * Where each group goes among its notes, given the points of each group's notes: near their middle, clear of the other
 * groups, and spread over the ground all the notes cover, as the middles of decks whose notes mix lie close together.
 */
export function placeDecks(groups: readonly (readonly Point[])[]): PlacedDeck[] {
  const middleOf = (points: readonly Point[]): Point => {
    let [x, y] = [0, 0];
    for (const point of points) [x, y] = [x + point.x, y + point.y];
    return { x: x / points.length, y: y / points.length };
  };
  const all = groups.flat();
  const middle = middleOf(all);
  let squares = 0;
  for (const { x, y } of all) squares += (x - middle.x) ** 2 + (y - middle.y) ** 2;
  // The radius of a disc whose points are as far from its middle, which a few stray notes don't stretch.
  const reach = Math.max(Math.sqrt((2 * squares) / all.length), leastReach);

  const placed = groups.map((points) => ({
    ...middleOf(points),
    radius: Math.max(reach * 0.4 * Math.sqrt(points.length / all.length), leastRadius),
  }));
  const from = (deck: Point) => Math.hypot(deck.x - middle.x, deck.y - middle.y);
  const furthest = Math.max(...placed.map(from));
  const spread = furthest > 0 ? Math.max(1, (reach * 0.9) / furthest) : 1;
  for (const deck of placed) {
    deck.x = middle.x + (deck.x - middle.x) * spread;
    deck.y = middle.y + (deck.y - middle.y) * spread;
  }
  forceSimulation(placed)
    .force('collide', forceCollide<PlacedDeck>((deck) => deck.radius + reach * 0.06).iterations(3))
    .stop()
    .tick(steps);
  return placed.map(({ x, y, radius }) => ({ x, y, radius }));
}

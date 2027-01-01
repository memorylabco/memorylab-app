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

// In the graph's units, which zoomed all the way out are a tenth of a screen point. Over less ground than this, or with a
// smaller radius, a small graph's decks can't be seen apart there.
const leastReach = 350;
const leastRadius = 40;
const rounds = 40;

/** Moves discs apart to leave `gap` between each two, or at least half of it where they are crowded, the smaller of each pair further. */
function clear(discs: PlacedDeck[], gap: number) {
  for (let round = 0, met = true; met && round < rounds; round++) {
    met = false;
    for (let i = 0; i < discs.length; i++) {
      const a = discs[i]!;
      for (let j = i + 1; j < discs.length; j++) {
        const b = discs[j]!;
        let [dx, dy] = [b.x - a.x, b.y - a.y];
        const apart = a.radius + b.radius + gap;
        if (dx * dx + dy * dy >= apart * apart) continue;
        // Two in the same place part in a direction of their own.
        if (dx === 0 && dy === 0) [dx, dy] = [Math.cos(i + j) * 0.01, Math.sin(i + j) * 0.01];
        const distance = Math.hypot(dx, dy);
        const over = (apart - distance) / distance;
        if (apart - distance > gap * 0.5) met = true;
        const share = b.radius ** 2 / (a.radius ** 2 + b.radius ** 2);
        a.x -= dx * over * share;
        a.y -= dy * over * share;
        b.x += dx * over * (1 - share);
        b.y += dy * over * (1 - share);
      }
    }
  }
}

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
  // The radius of a disc whose points are as far from its middle on the whole, which a few stray ones don't stretch.
  const reachOf = (points: readonly Point[]) => {
    let squares = 0;
    for (const { x, y } of points) squares += (x - middle.x) ** 2 + (y - middle.y) ** 2;
    return Math.sqrt((2 * squares) / points.length);
  };
  const reach = Math.max(reachOf(all), leastReach);

  // Smaller and closer the more decks there are, so together they cover about half the ground however many there are.
  const each = reach / Math.sqrt(groups.length);
  const least = Math.min(leastRadius, each * 0.35);
  const placed = groups.map((points) => ({ ...middleOf(points), radius: Math.hypot(least, reach * 0.4 * Math.sqrt(points.length / all.length)) }));
  const spread = Math.max(1, (reach * 0.9) / (reachOf(placed) || reach));
  for (const deck of placed) {
    const [dx, dy] = [(deck.x - middle.x) * spread, (deck.y - middle.y) * spread];
    const inward = Math.min(1, (reach * 0.9) / (Math.hypot(dx, dy) || 1));
    deck.x = middle.x + dx * inward;
    deck.y = middle.y + dy * inward;
  }
  clear(placed, Math.min(reach * 0.12, each * 0.5));
  return placed;
}

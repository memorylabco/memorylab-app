import { describe, expect, it, vi } from 'vitest';

import type { Graph, GraphLink, GraphNode } from './connectionGraph';
import { graphLayout, type LayoutCommand, type LayoutReport } from './graphLayout';
import type { Grouping } from './deckGroups';
import { deckZoom, graphScene, type GraphScene, type Point } from './graphScene';

const size = { width: 800, height: 600 };

const node = (id: string, linked: string[] = []): GraphNode => ({ id, title: id, deckId: null, unwritten: false, linked });
const link = (source: string, target: string): GraphLink => ({ id: `${source}-${target}`, source, target, relation: 'partOf', reason: 'Why' });

/** Three notes in a row, a—b—c, and one on its own. */
const row: Graph = {
  nodes: [node('a', ['b']), node('b', ['a', 'c']), node('c', ['b']), node('d')],
  links: [link('a', 'b'), link('b', 'c')],
};

let clock = 0;

/** Notes in a ring, each linked twice: mostly to one of the next thirty, sometimes to any, picked the same way each run. */
function library(notes: number): Graph {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const links = new Map<string, GraphLink>();
  while (links.size < notes * 2) {
    const from = Math.floor(random() * notes);
    const to = random() < 0.8 ? (from + 1 + Math.floor(random() * 30)) % notes : Math.floor(random() * notes);
    if (from !== to && !links.has(`n${to}-n${from}`)) links.set(`n${from}-n${to}`, link(`n${from}`, `n${to}`));
  }
  const linked = new Map<string, string[]>();
  for (const { source, target } of links.values()) {
    linked.set(source, [...(linked.get(source) ?? []), target]);
    linked.set(target, [...(linked.get(target) ?? []), source]);
  }
  return {
    nodes: Array.from({ length: notes }, (_, i) => node(`n${i}`, linked.get(`n${i}`))),
    links: [...links.values()],
  };
}

function settled(graph: Graph = row, options: Parameters<typeof graphScene>[0] = {}) {
  const scene = graphScene({ now: () => clock, ...options });
  scene.resize(size.width, size.height);
  scene.show(graph);
  settle(scene);
  return scene;
}

function settle(scene: GraphScene, every = 1000 / 60) {
  let frames = 0;
  while (scene.frame((clock += every))) if (++frames > 5000) throw new Error('The graph never settled');
  return frames;
}

const at = (scene: GraphScene, id: string) => {
  const body = scene.bodies.find((each) => each.id === id)!;
  return scene.toScreen(body);
};

const between = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** A point on the screen far from every note and line. */
function empty(scene: GraphScene): Point {
  for (let y = 10; y < size.height; y += 20) {
    for (let x = 10; x < size.width; x += 20) {
      const point = { x, y };
      const clear = scene.bodies.every((body) => distance(scene.toScreen(body), point) > 40);
      const off = scene.ties.every((tie) => distance(between(scene.toScreen(tie.source), scene.toScreen(tie.target)), point) > 40);
      if (clear && off) return point;
    }
  }
  throw new Error('No empty point');
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function tap(scene: GraphScene, point: Point, pointerId = 1) {
  scene.press(pointerId, point);
  return scene.release(pointerId, point);
}

describe('graphScene', () => {
  it('lays the notes out apart from each other, and fits them on the screen once settled', () => {
    const scene = settled();

    for (const body of scene.bodies) {
      const point = scene.toScreen(body);
      expect(point.x).toBeGreaterThan(0);
      expect(point.x).toBeLessThan(size.width);
      expect(point.y).toBeGreaterThan(0);
      expect(point.y).toBeLessThan(size.height);
      for (const other of scene.bodies) if (other !== body) expect(distance(body, other)).toBeGreaterThanOrEqual(body.radius + other.radius);
    }
  });

  it('settles in about the same time when frames come ten times a second', () => {
    const scene = graphScene({ now: () => clock });
    scene.resize(size.width, size.height);
    scene.show(row);

    expect(settle(scene, 100)).toBeLessThan(80);
  });

  it('settles in seconds where each frame takes long to draw and each step of the layout long to work out', () => {
    const [step, drawing] = [15, 120];
    const graph = library(200);
    let time = 0;
    // The scene looks at the clock between steps.
    const scene = graphScene({ now: () => (time += step) });
    scene.resize(size.width, size.height);
    scene.show(graph);
    let slowest = 0;

    for (let before = time; scene.frame(time); before = time) {
      time += drawing;
      slowest = Math.max(slowest, time - before);
      if (time > 60_000) throw new Error('The graph never settled');
    }

    expect(time).toBeLessThan(6000);
    expect(slowest).toBeLessThan(drawing * 2.5);
    const steady = settled(graph);
    expect(scene.view.k).toBeGreaterThan(steady.view.k * 0.98);
    expect(scene.view.k).toBeLessThan(steady.view.k * 1.02);
  });

  it('comes to rest in about two seconds at sixty frames a second', () => {
    const scene = graphScene({ now: () => clock });
    scene.resize(size.width, size.height);
    scene.show(row);

    expect(settle(scene)).toBeLessThan(125);
  });

  it('lays out 2,000 notes with no two overlapping', () => {
    const scene = settled(library(2000));

    const overlapping: string[] = [];
    for (const [i, body] of scene.bodies.entries()) {
      for (const other of scene.bodies.slice(i + 1)) {
        if (distance(body, other) < body.radius + other.radius) overlapping.push(`${body.id}-${other.id}`);
      }
    }
    expect(overlapping).toEqual([]);
  });

  it('opens a note that is tapped', () => {
    const scene = settled();

    expect(tap(scene, at(scene, 'b'))).toEqual({ open: row.nodes[1] });
  });

  it('opens a note pressed and moved less than a few pixels', () => {
    const scene = settled();
    const point = at(scene, 'b');

    scene.press(1, point);
    scene.move(1, { x: point.x + 2, y: point.y + 1 });

    expect(scene.release(1, { x: point.x + 2, y: point.y + 1 })).toEqual({ open: row.nodes[1] });
  });

  it('moves a note dragged under the pointer, without opening it', () => {
    const scene = settled();
    const to = { x: 100, y: 100 };

    scene.press(1, at(scene, 'd'));
    scene.move(1, { x: 300, y: 300 });
    scene.move(1, to);
    const action = scene.release(1, to);

    expect(action).toBeNull();
    expect(at(scene, 'd').x).toBeCloseTo(to.x);
    expect(at(scene, 'd').y).toBeCloseTo(to.y);
  });

  it('pans the graph dragged from an empty spot, keeping the line selected', () => {
    const scene = settled();
    expect(tap(scene, between(at(scene, 'a'), at(scene, 'b')))).toEqual({ select: row.links[0] });
    const start = empty(scene);
    const before = at(scene, 'a');

    scene.press(1, start);
    scene.move(1, { x: start.x + 50, y: start.y + 20 });

    expect(scene.release(1, { x: start.x + 50, y: start.y + 20 })).toBeNull();
    expect(at(scene, 'a').x).toBeCloseTo(before.x + 50);
    expect(at(scene, 'a').y).toBeCloseTo(before.y + 20);
    expect(scene.selected?.link).toEqual(row.links[0]);
  });

  it('selects a line that is tapped, and clears it when an empty spot is', () => {
    const scene = settled();

    expect(tap(scene, between(at(scene, 'b'), at(scene, 'c')))).toEqual({ select: row.links[1] });
    expect(scene.selected?.link).toEqual(row.links[1]);

    expect(tap(scene, empty(scene))).toEqual({ select: null });
    expect(scene.selected).toBeNull();
  });

  it('selects a line by its id, and drops it when the graph no longer has it', () => {
    const scene = settled();

    scene.select('a-b');
    expect(scene.selected?.link).toEqual(row.links[0]);

    scene.show({ nodes: row.nodes, links: [row.links[1]!] });
    expect(scene.selected).toBeNull();
  });

  it('keeps the graph point under the pointer where it is when zooming', () => {
    const scene = settled();
    const point = at(scene, 'a');

    scene.zoomAt({ x: point.x + 30, y: point.y - 10 }, 3);

    expect(at(scene, 'a').x).toBeCloseTo(point.x - 60);
    expect(at(scene, 'a').y).toBeCloseTo(point.y + 20);
  });

  it('ignores a second pointer while the first is pressed', () => {
    const scene = settled();
    const b = at(scene, 'b');

    scene.press(1, b);
    scene.press(2, empty(scene));
    scene.move(2, { x: 10, y: 10 });

    expect(scene.release(2, { x: 10, y: 10 })).toBeNull();
    expect(scene.release(1, b)).toEqual({ open: row.nodes[1] });
  });

  it('opens nothing when a pressed note leaves the graph, or the press is cancelled', () => {
    const scene = settled();

    scene.press(1, at(scene, 'd'));
    scene.show({ nodes: row.nodes.slice(0, 3), links: row.links });
    expect(scene.release(1, { x: 0, y: 0 })).toBeNull();

    const b = at(scene, 'b');
    scene.press(1, b);
    scene.cancel(1);
    expect(scene.release(1, b)).toBeNull();
  });

  it('keeps each note where it was when a note is added', () => {
    const scene = settled();
    const before = scene.bodies.map((body) => ({ id: body.id, x: body.x, y: body.y }));

    scene.show({ nodes: [...row.nodes, node('e')], links: row.links });

    for (const { id, x, y } of before) expect(scene.bodies.find((body) => body.id === id)).toMatchObject({ x, y });
  });

  it('brings a note focused off the screen into view', () => {
    const scene = settled();
    scene.zoomAt(at(scene, 'a'), 16);
    expect(at(scene, 'c').x > size.width || at(scene, 'c').x < 0 || at(scene, 'c').y > size.height || at(scene, 'c').y < 0).toBe(true);

    scene.focus('c');

    expect(scene.active?.id).toBe('c');
    expect(at(scene, 'c')).toEqual({ x: size.width / 2, y: size.height / 2 });
  });

  it('marks a line focused, with its two notes, bringing it into view', () => {
    const scene = settled();
    scene.zoomAt(at(scene, 'd'), 16);
    const before = between(at(scene, 'b'), at(scene, 'c'));
    expect(before.x > size.width || before.x < 0 || before.y > size.height || before.y < 0).toBe(true);

    scene.focus('b-c');

    expect(scene.focusedLine?.link).toEqual(row.links[1]);
    expect(scene.active).toBeNull();
    expect([...scene.near].map((body) => body.id).sort()).toEqual(['b', 'c']);
    const middle = between(at(scene, 'b'), at(scene, 'c'));
    expect(middle.x).toBeCloseTo(size.width / 2);
    expect(middle.y).toBeCloseTo(size.height / 2);
  });

  it('tells its renderer when the view pans', () => {
    const onChange = vi.fn();
    const scene = settled(row, { onChange });
    onChange.mockClear();
    const start = empty(scene);

    scene.press(1, start);
    scene.move(1, { x: start.x + 40, y: start.y });

    expect(onChange).toHaveBeenCalled();
  });

  it('has the line tapped selected by the time it tells its renderer', () => {
    let seen: unknown = 'not told';
    let told: GraphScene | undefined;
    const scene = settled(row, { onChange: () => (seen = told?.selected?.link ?? null) });
    told = scene;
    const line = between(at(scene, 'a'), at(scene, 'b'));

    tap(scene, line);
    expect(seen).toEqual(row.links[0]);

    tap(scene, empty(scene));
    expect(seen).toBeNull();
  });

  describe('given the place another scene was left', () => {
    const points = (scene: GraphScene) => scene.bodies.map((body) => scene.toScreen(body));
    const reopened = (left: GraphScene, graph = row, { width, height } = size) => {
      const scene = graphScene({ now: () => clock, place: left.place()! });
      scene.resize(width, height);
      scene.show(graph);
      return scene;
    };

    it('shows every note where it was, at the same zoom, in its first frame and after', () => {
      const left = settled();
      left.zoomAt({ x: 100, y: 200 }, 2.5);
      const b = at(left, 'b');
      left.press(1, b);
      left.move(1, { x: b.x + 40, y: b.y + 30 });
      left.release(1, { x: b.x + 40, y: b.y + 30 });
      settle(left);

      const scene = reopened(left);
      expect(scene.frame((clock += 16))).toBe(false);

      for (const [i, point] of points(scene).entries()) expect(distance(point, points(left)[i]!)).toBeLessThan(0.01);
      expect(scene.view.k).toBeCloseTo(left.view.k);
    });

    it('keeps the zoom when a note was added since', () => {
      const left = settled();
      left.zoomAt({ x: 100, y: 200 }, 2.5);

      const scene = reopened(left, { ...row, nodes: [...row.nodes, node('e')] });
      settle(scene);

      expect(scene.view.k).toBeCloseTo(left.view.k);
      expect(scene.bodies).toHaveLength(5);
    });

    it('keeps the middle in the middle of a screen of another size', () => {
      const left = settled();
      left.zoomAt({ x: 100, y: 200 }, 2.5);
      const from = at(left, 'a');

      const scene = reopened(left, row, { width: 400, height: 300 });
      scene.frame((clock += 16));

      expect(distance(at(scene, 'a'), { x: from.x - 200, y: from.y - 150 })).toBeLessThan(0.01);
    });

    it('goes on settling and fitting when left before it had', () => {
      const left = graphScene({ now: () => clock });
      left.resize(size.width, size.height);
      left.show(row);
      for (let i = 0; i < 10; i++) left.frame((clock += 16));

      const scene = reopened(left);
      settle(scene);

      const fitted = settled();
      expect(scene.view.k).toBeGreaterThan(fitted.view.k * 0.9);
      expect(scene.view.k).toBeLessThan(fitted.view.k * 1.1);
      for (const { x, y } of points(scene)) {
        expect(x > 0 && x < size.width && y > 0 && y < size.height).toBe(true);
      }
    });

    it('is at rest when shown nothing before the graph that had settled', () => {
      const scene = reopened(settled(), { nodes: [], links: [] });

      scene.show(row);

      expect(scene.frame((clock += 16))).toBe(false);
    });

    it('has no place before anything is drawn', () => {
      expect(graphScene().place()).toBeNull();
    });
  });

  describe('zoomed out past the level that shows decks', () => {
    /** A library in three decks of 100, 60 and 40 notes, with more connections between the first two than the rest. */
    const graph = library(200);
    const deckOf = (i: number) => (i < 100 ? 'big' : i < 160 ? 'middle' : 'small');
    const group = (id: string, linked: string[]) => ({
      id,
      kind: 'deck' as const,
      title: id,
      noteIds: graph.nodes.filter((_, i) => deckOf(i) === id).map((each) => each.id),
      linked,
    });
    const grouping: Grouping = {
      groups: [group('big', ['middle', 'small']), group('middle', ['big']), group('small', ['big'])],
      links: [
        { source: 'big', target: 'middle', connections: 40 },
        { source: 'big', target: 'small', connections: 4 },
      ],
    };
    const middle = { x: size.width / 2, y: size.height / 2 };

    function zoomedOut(given: Grouping = grouping) {
      const scene = graphScene({ now: () => clock });
      scene.resize(size.width, size.height);
      scene.show(graph, given);
      settle(scene);
      scene.zoomAt(middle, (deckZoom * 0.9) / scene.view.k);
      return scene;
    }

    const deck = (scene: GraphScene, id: string) => scene.decks.find((each) => each.id === id)!;
    const onScreen = ({ x, y }: Point) => x >= 0 && x <= size.width && y >= 0 && y <= size.height;

    it('shows decks there, and the notes again where they were once zoomed back in', () => {
      const scene = graphScene({ now: () => clock });
      scene.resize(size.width, size.height);
      scene.show(graph, grouping);
      settle(scene);
      expect(scene.grouped).toBe(false);
      const before = scene.bodies.map((body) => scene.toScreen(body));
      const out = (deckZoom * 0.9) / scene.view.k;

      scene.zoomAt(middle, out);
      expect(scene.grouped).toBe(true);
      scene.zoomAt(middle, 1 / out);

      expect(scene.grouped).toBe(false);
      for (const [i, body] of scene.bodies.entries()) expect(distance(scene.toScreen(body), before[i]!)).toBeLessThan(0.01);
    });

    it('sizes each deck by its notes, clear of the others, over the ground its notes cover', () => {
      const scene = zoomedOut();

      const [big, second, small] = scene.decks;
      expect(big!.radius).toBeGreaterThan(second!.radius);
      expect(second!.radius).toBeGreaterThan(small!.radius);
      for (const each of scene.decks) {
        for (const other of scene.decks) if (other !== each) expect(distance(each, other)).toBeGreaterThan(each.radius + other.radius);
      }
      const reach = (all: readonly Point[]) => Math.max(...all.map((point) => Math.hypot(point.x, point.y)));
      expect(reach(scene.decks)).toBeLessThan(reach(scene.bodies));
    });

    it('keeps decks apart when their notes are mixed evenly', () => {
      const mixed = { ...grouping, groups: grouping.groups.map((each, i) => ({ ...each, noteIds: graph.nodes.filter((_, j) => j % 3 === i).map((n) => n.id) })) };

      const scene = zoomedOut(mixed);

      for (const each of scene.decks) {
        for (const other of scene.decks) if (other !== each) expect(distance(each, other)).toBeGreaterThan(each.radius + other.radius);
      }
    });

    /** Decks of the given numbers of notes, none linked, at rest. */
    function unlinked(counts: number[]) {
      const groups = counts.map((count, i) => ({ ...group(`d${i}`, []), noteIds: Array.from({ length: count }, (_, j) => `d${i}-${j}`) }));
      const scene = graphScene({ now: () => clock });
      scene.resize(size.width, size.height);
      scene.show({ nodes: groups.flatMap(({ noteIds }) => noteIds.map((id) => node(id))), links: [] }, { groups, links: [] });
      settle(scene);
      return scene;
    }

    it.each([200, 250])('fits %i decks on the screen, clear of each other', (count) => {
      const scene = unlinked(Array.from({ length: count }, () => 10));

      scene.fit();

      expect(scene.grouped).toBe(true);
      for (const [i, each] of scene.decks.entries()) {
        const [at, radius] = [scene.toScreen(each), each.radius * scene.view.k];
        expect(at.x - radius > 0 && at.x + radius < size.width && at.y - radius > 0 && at.y + radius < size.height, each.id).toBe(true);
        for (const other of scene.decks.slice(i + 1)) expect(distance(each, other)).toBeGreaterThan(each.radius + other.radius);
      }
    });

    it('draws a deck larger than each with fewer notes in a small graph too', () => {
      const scene = unlinked([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);

      scene.zoomAt(middle, 0.001);

      for (const [i, each] of scene.decks.slice(1).entries()) expect(scene.decks[i]!.radius / each.radius).toBeGreaterThan(1.01);
      expect(scene.decks.at(-1)!.radius * scene.view.k).toBeGreaterThanOrEqual(4);
    });

    it.each([2, 5])('keeps %i decks of one note each apart, large enough to see, and each under the pointer at its middle, zoomed all the way out', (count) => {
      const scene = unlinked(Array.from({ length: count }, () => 1));

      scene.zoomAt(middle, 0.001);

      for (const each of scene.decks) {
        expect(each.radius * scene.view.k).toBeGreaterThanOrEqual(4);
        for (const other of scene.decks) if (other !== each) expect(distance(each, other)).toBeGreaterThan(each.radius + other.radius);
        scene.move(1, scene.toScreen(each));
        expect(scene.activeDeck?.id).toBe(each.id);
      }
    });

    it('makes the line for more connections the heavier', () => {
      const scene = zoomedOut();

      const [many, few] = scene.deckTies;
      expect(many!.weight).toBeGreaterThan(few!.weight);
    });

    it('goes on showing notes where there is only one deck to show', () => {
      const scene = zoomedOut({ groups: [grouping.groups[0]!], links: [] });

      expect(scene.grouped).toBe(false);
    });

    it('zooms in to a deck that is tapped, until its notes show, opening none', () => {
      const scene = zoomedOut();

      const action = tap(scene, scene.toScreen(deck(scene, 'small')));

      expect(action).toBeNull();
      expect(scene.grouped).toBe(false);
      const notes = new Set(grouping.groups[2]!.noteIds);
      expect(scene.bodies.filter((body) => notes.has(body.id) && onScreen(scene.toScreen(body))).length).toBeGreaterThan(0);
    });

    it('names a note of the deck opened that is on the screen', () => {
      const scene = zoomedOut();

      const id = scene.openDeck('middle')!;

      expect(grouping.groups[1]!.noteIds).toContain(id);
      expect(onScreen(at(scene, id))).toBe(true);
    });

    it('pans when dragged from a deck', () => {
      const scene = zoomedOut();
      const start = scene.toScreen(deck(scene, 'big'));

      scene.press(1, start);
      scene.move(1, { x: start.x + 50, y: start.y + 20 });
      expect(scene.release(1, { x: start.x + 50, y: start.y + 20 })).toBeNull();

      expect(scene.grouped).toBe(true);
      expect(distance(scene.toScreen(deck(scene, 'big')), { x: start.x + 50, y: start.y + 20 })).toBeLessThan(0.01);
    });

    it('marks a deck focused or pointed at, with the decks it is linked to', () => {
      const scene = zoomedOut();

      scene.focus('small');
      expect(scene.activeDeck?.id).toBe('small');
      expect([...scene.nearDecks].map((each) => each.id).sort()).toEqual(['big', 'small']);

      scene.move(1, scene.toScreen(deck(scene, 'middle')));
      expect(scene.activeDeck?.id).toBe('middle');
      expect(scene.under).toBe('deck');
    });

    it('zooms in to a note focused, or a line selected, which decks would hide', () => {
      const focused = zoomedOut();
      focused.focus('n5');
      expect(focused.grouped).toBe(false);
      expect(onScreen(at(focused, 'n5'))).toBe(true);

      const selected = zoomedOut();
      selected.select(graph.links[0]!.id);
      expect(selected.grouped).toBe(false);
    });
  });

  describe('with its layout running elsewhere', () => {
    /** A layout on another thread: it hears what it is told, and its reports arrive, only when the test says so. */
    function elsewhere() {
      const layout = graphLayout();
      const told: LayoutCommand[] = [];
      let arrived: LayoutReport | null = null;
      return {
        tell: (command: LayoutCommand) => void told.push(command),
        latest: () => arrived,
        hear() {
          for (const command of told.splice(0)) layout.tell(command);
        },
        step() {
          layout.step();
          arrived = layout.report();
        },
        finish() {
          this.hear();
          while (layout.settling) this.step();
        },
      };
    }

    function shown(graph: Graph = row) {
      const layout = elsewhere();
      const scene = graphScene({ now: () => clock, layout });
      scene.resize(size.width, size.height);
      scene.show(graph);
      return { scene, layout };
    }

    const nextFrame = (scene: GraphScene) => scene.frame((clock += 16));

    function atRest(graph: Graph = row) {
      const { scene, layout } = shown(graph);
      layout.finish();
      settle(scene);
      return { scene, layout };
    }

    it('is settling from the moment a graph is shown until the layout reports that it has come to rest', () => {
      const { scene, layout } = shown();

      for (let i = 0; i < 20; i++) expect(nextFrame(scene)).toBe(true);
      layout.finish();
      nextFrame(scene);

      expect(nextFrame(scene)).toBe(false);
    });

    it('comes to rest as it does with its own layout', () => {
      const own = settled();
      const { scene } = atRest();

      for (const [i, body] of scene.bodies.entries()) expect(distance(body, own.bodies[i]!)).toBeLessThan(0.01);
    });

    it('keeps a dragged note under the pointer while the layout has yet to hear of it, and after it is let go', () => {
      const { scene, layout } = shown();
      layout.hear();
      for (let i = 0; i < 10; i++) layout.step();
      nextFrame(scene);
      const to = { x: 100, y: 100 };

      scene.press(1, at(scene, 'b'));
      scene.move(1, to);
      layout.step();
      nextFrame(scene);
      expect(distance(at(scene, 'b'), to)).toBeLessThan(0.01);

      scene.release(1, to);
      const left = { ...scene.bodies.find((body) => body.id === 'b')! };
      layout.step();
      nextFrame(scene);
      expect(distance(scene.bodies.find((body) => body.id === 'b')!, left)).toBeLessThan(0.01);
    });

    it('pulls the notes linked to one that is dragged, and lets that note go once it is released', () => {
      const { scene, layout } = atRest();
      const a = { ...scene.bodies.find((body) => body.id === 'a')! };
      const b = at(scene, 'b');
      const to = { x: b.x + 300, y: b.y };

      scene.press(1, b);
      scene.move(1, to);
      layout.hear();
      for (let i = 0; i < 20; i++) layout.step();
      expect(nextFrame(scene)).toBe(true);
      expect(distance(scene.bodies.find((body) => body.id === 'a')!, a)).toBeGreaterThan(5);

      const held = { ...scene.bodies.find((body) => body.id === 'b')! };
      scene.release(1, to);
      layout.finish();
      settle(scene);
      expect(distance(scene.bodies.find((body) => body.id === 'b')!, held)).toBeGreaterThan(5);
    });

    it('moves no note of the graph it shows by a report about the one before', () => {
      const { scene, layout } = shown();
      layout.hear();
      layout.step();
      nextFrame(scene);
      const [, b, c] = scene.bodies.map((body) => ({ ...body }));

      scene.show({ nodes: row.nodes.slice(1, 3), links: [row.links[1]!] });
      for (let i = 0; i < 30; i++) layout.step();
      nextFrame(scene);

      expect(scene.bodies.map(({ id, x, y }) => ({ id, x, y }))).toEqual([b, c].map(({ id, x, y }) => ({ id, x, y })));
      layout.finish();
      settle(scene);
      expect(distance(scene.bodies[0]!, b)).toBeGreaterThan(5);
    });

    it('does not start settling when a note is tapped', () => {
      const { scene, layout } = atRest();

      tap(scene, at(scene, 'b'));
      layout.hear();

      expect(nextFrame(scene)).toBe(false);
    });
  });
});

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force';

import type { Graph, GraphLink, GraphNode } from './connectionGraph';

export type Point = { x: number; y: number };

/** Where the graph's origin sits on the screen, and how many screen points one graph unit spans. */
export type View = { x: number; y: number; k: number };

export type GraphBody = SimulationNodeDatum & { id: string; node: GraphNode; radius: number; x: number; y: number };

export type GraphTie = { link: GraphLink; source: GraphBody; target: GraphBody };

/** What a tap asks for: a note opened, or a line selected, or none when the tap misses every line. */
export type GraphAction = { open: GraphNode } | { select: GraphLink | null };

type Press = { pointerId: number; start: Point; last: Point; moved: boolean; body: GraphBody | null };

const minZoom = 0.1;
const maxZoom = 16;
const fitZoom = 4;
const fitPadding = 60;
const follow = 0.12;
const frameMs = 1000 / 60;
// Slow frames tick more than once, so the layout settles in about the same time, within this much work a frame, or as
// much as drawing takes where that is longer.
const maxTicks = 8;
const tickBudgetMs = 10;
const lineReach = 6;
const restingAlpha = 0.001;
// The layout comes to rest after this many ticks, about two seconds at 60 fps.
const settleTicks = 120;

// Hubs grow by the square root of their links, so one with dozens stays in proportion.
const radiusOf = (node: GraphNode) => 2 + Math.sqrt(node.linked.length) * 0.6;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

const structure = (graph: Graph) =>
  JSON.stringify([graph.nodes.map((node) => node.id), graph.links.map((link) => [link.id, link.source, link.target])]);

function fitted(bodies: GraphBody[], width: number, height: number): View {
  if (bodies.length === 0) return { x: width / 2, y: height / 2, k: 1 };
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const { x, y } of bodies) {
    [minX, maxX, minY, maxY] = [Math.min(minX, x), Math.max(maxX, x), Math.min(minY, y), Math.max(maxY, y)];
  }
  const k = clamp(
    Math.min((width - fitPadding * 2) / Math.max(maxX - minX, 1), (height - fitPadding * 2) / Math.max(maxY - minY, 1), fitZoom),
    minZoom,
    maxZoom,
  );
  return { x: width / 2 - ((minX + maxX) / 2) * k, y: height / 2 - ((minY + maxY) / 2) * k, k };
}

function distanceToLine(point: Point, { source, target }: GraphTie) {
  const [dx, dy] = [target.x - source.x, target.y - source.y];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : clamp(((point.x - source.x) * dx + (point.y - source.y) * dy) / length, 0, 1);
  return Math.hypot(point.x - (source.x + t * dx), point.y - (source.y + t * dy));
}

/** How a graph was left: where its notes were, what was in the middle of the screen, how far it was zoomed, and how far it had settled. */
export type GraphPlace = {
  points: ReadonlyMap<string, Point>;
  middle: Point;
  k: number;
  alpha: number;
  /** Whether the view was still fitting itself to the notes. */
  following: boolean;
  shape: string;
};

export type GraphSceneOptions = {
  /** Called whenever what is drawn changes, so the renderer draws again. */
  onChange?: () => void;
  /** The time in milliseconds, which bounds the layout's work each frame. */
  now?: () => number;
  /** How far a press moves, in screen points, before it drags rather than taps. A finger needs more than a mouse. */
  slop?: number;
  /** The place another scene was left, to open this one at. */
  place?: GraphPlace;
};

export type GraphScene = {
  readonly bodies: readonly GraphBody[];
  readonly ties: readonly GraphTie[];
  readonly view: View;
  /** Whether the graph has a view yet. Until then nothing is drawn, so it doesn't flash at the wrong scale. */
  readonly viewed: boolean;
  /** Whether the layout is still settling. */
  readonly settling: boolean;
  /** The note pointed at, or else the one focused. */
  readonly active: GraphBody | null;
  readonly selected: GraphTie | null;
  /** The line the keyboard is on, if it is on a line rather than a note. */
  readonly focusedLine: GraphTie | null;
  /** The notes to mark: the active one and its neighbours, or else the ends of the focused or selected line. Empty for none. */
  readonly near: ReadonlySet<GraphBody>;
  /** What an unpressed pointer is over. */
  readonly under: 'note' | 'line' | null;
  /** Whether a note is being dragged. */
  readonly dragging: boolean;
  /** Shows the graph, keeping where each note already in it was. */
  show(graph: Graph): void;
  resize(width: number, height: number): void;
  /** Advances the layout and the view for a frame drawn at `time`, in milliseconds. True while more frames are needed. */
  frame(time: number): boolean;
  press(pointerId: number, point: Point): void;
  /** A pointer moving, pressed or not. */
  move(pointerId: number, point: Point): void;
  release(pointerId: number, point: Point): GraphAction | null;
  cancel(pointerId: number): void;
  /** The pointer has left the graph. */
  leave(): void;
  zoomAt(point: Point, factor: number): void;
  zoom(factor: number): void;
  fit(): void;
  /** Marks a note or a line as the keyboard's, by its id, bringing it into view, or none. */
  focus(id: string | null): void;
  /** Selects the line with the id, bringing it into view, or none. */
  select(id: string | null): void;
  toScreen(point: Point): Point;
  /** Where the graph is now, for another scene to open at, or null before it has a view. */
  place(): GraphPlace | null;
};

/** A graph's layout, laid out by d3-force, with its view and what the pointer does to them, for any renderer to draw. */
export function graphScene({ onChange = () => {}, now = Date.now, slop = 3, place }: GraphSceneOptions = {}): GraphScene {
  let bodies: GraphBody[] = [];
  let ties: GraphTie[] = [];
  let shape = '';
  let simulation: Simulation<GraphBody, GraphTie> | null = null;
  let view: View = { x: 0, y: 0, k: 1 };
  let size = { width: 0, height: 0 };
  let following = false;
  let viewed = false;
  let hovered: GraphBody | null = null;
  let under: 'note' | 'line' | null = null;
  let focused: GraphBody | null = null;
  let selected: GraphTie | null = null;
  let focusedLine: GraphTie | null = null;
  let press: Press | null = null;
  let ticked = 0;
  let reopening = place;

  const settling = () => !!simulation && simulation.alpha() >= simulation.alphaMin();
  const toGraph = (point: Point): Point => ({ x: (point.x - view.x) / view.k, y: (point.y - view.y) / view.k });
  const toScreen = (point: Point): Point => ({ x: view.x + point.x * view.k, y: view.y + point.y * view.k });
  const offScreen = (point: Point) => {
    const at = toScreen(point);
    return at.x < 0 || at.x > size.width || at.y < 0 || at.y > size.height;
  };
  const middle = ({ source, target }: GraphTie): Point => ({ x: (source.x + target.x) / 2, y: (source.y + target.y) / 2 });
  const centre = (point: Point) => {
    view = { ...view, x: size.width / 2 - point.x * view.k, y: size.height / 2 - point.y * view.k };
    following = false;
  };

  function bodyAt(point: Point) {
    if (!viewed) return null;
    const at = toGraph(point);
    for (let i = bodies.length - 1; i >= 0; i--) {
      const body = bodies[i]!;
      const reach = body.radius + 4 / view.k;
      if ((body.x - at.x) ** 2 + (body.y - at.y) ** 2 <= reach * reach) return body;
    }
    return null;
  }

  function tieAt(point: Point) {
    if (!viewed) return null;
    const at = toGraph(point);
    let nearest: GraphTie | null = null;
    let best = lineReach / view.k;
    for (const tie of ties) {
      const distance = distanceToLine(at, tie);
      if (distance <= best) [nearest, best] = [tie, distance];
    }
    return nearest;
  }

  function hover(point: Point | null) {
    const body = point ? bodyAt(point) : null;
    const over = body ? 'note' : point && tieAt(point) ? 'line' : null;
    if (body === hovered && over === under) return;
    hovered = body;
    under = over;
    onChange();
  }

  function zoomAt(point: Point, factor: number) {
    const k = clamp(view.k * factor, minZoom, maxZoom);
    view = { x: point.x - (point.x - view.x) * (k / view.k), y: point.y - (point.y - view.y) * (k / view.k), k };
    following = false;
    viewed = true;
    onChange();
  }

  /** Opens at the place given, once there are notes and the screen's size is known. */
  function reopen() {
    if (!reopening || bodies.length === 0 || size.width === 0) return;
    const { middle: at, k } = reopening;
    view = { x: size.width / 2 - at.x * k, y: size.height / 2 - at.y * k, k };
    viewed = true;
    following = reopening.following;
    reopening = undefined;
  }

  function unpin(body: GraphBody | null) {
    if (!body) return;
    body.fx = null;
    body.fy = null;
    simulation?.alphaTarget(0);
  }

  return {
    get bodies() {
      return bodies;
    },
    get ties() {
      return ties;
    },
    get view() {
      return view;
    },
    get viewed() {
      return viewed;
    },
    get settling() {
      return settling();
    },
    get active() {
      return hovered ?? focused;
    },
    get selected() {
      return selected;
    },
    get focusedLine() {
      return focusedLine;
    },
    get near() {
      const active = hovered ?? focused;
      const line = active ? null : (focusedLine ?? selected);
      if (!active) return new Set(line ? [line.source, line.target] : []);
      const near = new Set([active]);
      for (const tie of ties) {
        if (tie.source === active) near.add(tie.target);
        if (tie.target === active) near.add(tie.source);
      }
      return near;
    },
    get under() {
      return under;
    },
    get dragging() {
      return !!press?.body && press.moved;
    },

    show(graph) {
      const byId = new Map(graph.nodes.map((node) => [node.id, node]));
      const links = new Map(graph.links.map((link) => [link.id, link]));
      const next = structure(graph);
      if (next === shape) {
        for (const body of bodies) {
          body.node = byId.get(body.id)!;
          body.radius = radiusOf(body.node);
        }
        for (const tie of ties) tie.link = links.get(tie.link.id)!;
        return onChange();
      }
      const before = new Map(bodies.map((body) => [body.id, body]));
      const sameNotes = before.size === graph.nodes.length && graph.nodes.every((node) => before.has(node.id));
      const golden = Math.PI * (3 - Math.sqrt(5));
      // Notes new to the graph start on a sunflower spiral, so the first layout unfolds the same way each time.
      bodies = graph.nodes.map((node, i) => {
        const kept = before.get(node.id);
        const left = reopening?.points.get(node.id);
        const spiral = 10 * Math.sqrt(0.5 + i);
        return {
          id: node.id,
          node,
          radius: radiusOf(node),
          x: kept?.fx ?? kept?.x ?? left?.x ?? spiral * Math.cos(i * golden),
          y: kept?.fy ?? kept?.y ?? left?.y ?? spiral * Math.sin(i * golden),
          vx: kept?.vx ?? 0,
          vy: kept?.vy ?? 0,
          fx: kept?.fx,
          fy: kept?.fy,
        };
      });
      const now = new Map(bodies.map((body) => [body.id, body]));
      ties = graph.links.map((link) => ({ link, source: now.get(link.source)!, target: now.get(link.target)! }));
      shape = next;
      const still = (body: GraphBody | null) => (body ? (now.get(body.id) ?? null) : null);
      hovered = still(hovered);
      focused = still(focused);
      const kept = (tie: GraphTie | null) => (tie ? (ties.find((each) => each.link.id === tie.link.id) ?? null) : null);
      selected = kept(selected);
      focusedLine = kept(focusedLine);
      if (press?.body) {
        press.body = still(press.body);
        // A press on a note that has gone ends there.
        if (!press.body) press = null;
      }
      let alpha = before.size === 0 ? 1 : 0.3;
      if (reopening) alpha = reopening.shape === shape ? reopening.alpha : 0.3;
      simulation?.stop();
      simulation = forceSimulation(bodies)
        .velocityDecay(0.25)
        .alphaMin(restingAlpha)
        .alphaDecay(1 - restingAlpha ** (1 / settleTicks))
        .force('link', forceLink<GraphBody, GraphTie>(ties).distance(30))
        .force('charge', forceManyBody().strength(-80).theta(1.2))
        .force('x', forceX(0).strength(0.15))
        .force('y', forceY(0).strength(0.15))
        .force('collide', forceCollide<GraphBody>((body) => body.radius + 3))
        .alpha(alpha)
        .stop();
      if (!sameNotes && !press) following = true;
      reopen();
      onChange();
    },

    resize(width, height) {
      if (viewed) view = { ...view, x: view.x + (width - size.width) / 2, y: view.y + (height - size.height) / 2 };
      size = { width, height };
      reopen();
      if (!viewed && bodies.length > 0) following = true;
      onChange();
    },

    frame(time) {
      const moving = settling();
      let ticks = 0;
      if (moving) {
        const since = ticked ? time - ticked : 0;
        const owed = clamp(Math.round(since / frameMs), 1, maxTicks);
        const budget = Math.max(tickBudgetMs, since / 2);
        const start = now();
        do simulation!.tick();
        while (++ticks < owed && now() - start < budget);
      }
      ticked = moving ? time : 0;
      if (following && size.width > 0) {
        const target = fitted(bodies, size.width, size.height);
        // As far as that many frames of one tick each would take it.
        const share = 1 - (1 - follow) ** Math.max(1, ticks);
        view = viewed
          ? { x: view.x + (target.x - view.x) * share, y: view.y + (target.y - view.y) * share, k: view.k + (target.k - view.k) * share }
          : target;
        viewed = true;
      }
      if (!moving) following = false;
      return moving;
    },

    press(pointerId, point) {
      // A second finger or pen is ignored until the first lifts.
      if (press) return;
      const body = bodyAt(point);
      press = { pointerId, start: point, last: point, moved: false, body };
      if (body) {
        body.fx = body.x;
        body.fy = body.y;
      }
    },

    move(pointerId, point) {
      if (!press) return hover(point);
      if (press.pointerId !== pointerId) return;
      if (!press.moved && Math.hypot(point.x - press.start.x, point.y - press.start.y) <= slop) return;
      press.moved = true;
      following = false;
      if (press.body) {
        const at = toGraph(point);
        press.body.fx = press.body.x = at.x;
        press.body.fy = press.body.y = at.y;
        simulation?.alphaTarget(0.3);
        if (!settling()) simulation?.alpha(0.3);
      } else {
        view = { ...view, x: view.x + point.x - press.last.x, y: view.y + point.y - press.last.y };
      }
      press.last = point;
      onChange();
    },

    release(pointerId, point) {
      if (press?.pointerId !== pointerId) return null;
      const done = press;
      press = null;
      unpin(done.body);
      let action: GraphAction | null = null;
      if (!done.moved && done.body) action = { open: done.body.node };
      else if (!done.moved) {
        selected = tieAt(point);
        action = { select: selected?.link ?? null };
      }
      onChange();
      return action;
    },

    cancel(pointerId) {
      if (press?.pointerId !== pointerId) return;
      unpin(press.body);
      press = null;
      onChange();
    },

    leave() {
      if (!press) hover(null);
    },

    zoomAt,

    zoom(factor) {
      zoomAt({ x: size.width / 2, y: size.height / 2 }, factor);
    },

    fit() {
      view = fitted(bodies, size.width, size.height);
      following = false;
      viewed = true;
      onChange();
    },

    focus(id) {
      focused = id === null ? null : (bodies.find((body) => body.id === id) ?? null);
      focusedLine = id === null || focused ? null : (ties.find((tie) => tie.link.id === id) ?? null);
      // The note marked is the one the pointer or the keyboard came to last.
      if (focused || focusedLine) hovered = null;
      const point = focused ?? (focusedLine && middle(focusedLine));
      if (point && viewed && offScreen(point)) centre(point);
      onChange();
    },

    select(id) {
      selected = id === null ? null : (ties.find((tie) => tie.link.id === id) ?? null);
      if (selected && viewed && offScreen(middle(selected))) centre(middle(selected));
      onChange();
    },

    toScreen,

    place() {
      if (!viewed || bodies.length === 0) return null;
      return {
        points: new Map(bodies.map(({ id, x, y }) => [id, { x, y }])),
        middle: toGraph({ x: size.width / 2, y: size.height / 2 }),
        k: view.k,
        alpha: simulation?.alpha() ?? 0,
        following,
        shape,
      };
    },
  };
}

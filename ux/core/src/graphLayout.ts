import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force';

/** A graph for a layout to start from. Its notes are known by their place in the list. */
export type LayoutGraph = {
  radii: Float32Array;
  /** Each note's x, then its y. */
  points: Float32Array;
  /** The two notes each line joins. */
  links: Uint32Array;
  /** How far from rest it starts, from 1 to 0. */
  alpha: number;
};

/** What a layout is told. A note held stays where it is put, and one dragged pulls the others after it, until released. */
export type LayoutCommand = { id: number } & (
  | { type: 'start'; graph: LayoutGraph }
  | { type: 'hold' | 'drag'; note: number; x: number; y: number }
  | { type: 'release' }
);

/** Where a layout has the notes, how far it is from rest, its steps since it started, and the last command it had heard. */
export type LayoutReport = { points: Float32Array; alpha: number; steps: number; heard: number };

/** A layout as its scene sees it, whether it runs on the scene's thread or another. */
export type LayoutRunner = {
  tell(command: LayoutCommand): void;
  /** The layout's latest report, for a frame drawn at `time` in milliseconds, or null if it has none. */
  latest(time: number): LayoutReport | null;
};

type Body = SimulationNodeDatum & { radius: number };

const restingAlpha = 0.001;
// The layout comes to rest after this many steps, about two seconds at 60 a second.
const settleSteps = 120;
const draggingAlpha = 0.3;
const maxSteps = 8;

/** How often a layout steps, in milliseconds, so a small graph unfolds rather than jumps. */
export const layoutStepMs = 1000 / 60;

export const isSettling = (alpha: number) => alpha >= restingAlpha;

export type GraphLayout = {
  readonly settling: boolean;
  tell(command: LayoutCommand): void;
  /** Takes the steps due after `since` milliseconds, at least one, stopping early once they have taken `budget` milliseconds. */
  step(since?: number, budget?: number): void;
  report(): LayoutReport;
};

/** Lays a graph out with d3-force, a step at a time, on whichever thread it is made. */
export function graphLayout(now: () => number = Date.now): GraphLayout {
  let bodies: Body[] = [];
  let simulation: Simulation<Body, undefined> | null = null;
  let held: Body | null = null;
  let steps = 0;
  let heard = 0;

  function start({ radii, points, links, alpha }: LayoutGraph) {
    bodies = Array.from(radii, (radius, i) => ({ radius, x: points[i * 2]!, y: points[i * 2 + 1]! }));
    const ties = Array.from({ length: links.length / 2 }, (_, i) => ({ source: links[i * 2]!, target: links[i * 2 + 1]! }));
    held = null;
    steps = 0;
    simulation = forceSimulation(bodies)
      .velocityDecay(0.25)
      .alphaMin(restingAlpha)
      .alphaDecay(1 - restingAlpha ** (1 / settleSteps))
      .force('link', forceLink(ties).distance(30))
      .force('charge', forceManyBody().strength(-80).theta(1.2))
      .force('x', forceX(0).strength(0.15))
      .force('y', forceY(0).strength(0.15))
      .force('collide', forceCollide<Body>((body) => body.radius + 3))
      .alpha(alpha)
      .stop();
  }

  function release() {
    if (held) held.fx = held.fy = null;
    held = null;
    simulation?.alphaTarget(0);
  }

  const settling = () => !!simulation && isSettling(simulation.alpha());

  return {
    get settling() {
      return settling();
    },

    tell(command) {
      heard = command.id;
      if (command.type === 'start') return start(command.graph);
      if (command.type === 'release') return release();
      held = bodies[command.note]!;
      held.fx = held.x = command.x;
      held.fy = held.y = command.y;
      if (command.type === 'hold') return;
      simulation!.alphaTarget(draggingAlpha);
      if (!settling()) simulation!.alpha(draggingAlpha);
    },

    step(since = 0, budget = Infinity) {
      const due = Math.min(maxSteps, Math.max(1, Math.round(since / layoutStepMs)));
      const started = now();
      let taken = 0;
      do simulation?.tick();
      while (++taken < due && now() - started < budget);
      steps += taken;
    },

    report() {
      const points = new Float32Array(bodies.length * 2);
      for (const [i, body] of bodies.entries()) {
        points[i * 2] = body.x!;
        points[i * 2 + 1] = body.y!;
      }
      return { points, alpha: simulation?.alpha() ?? 0, steps, heard };
    },
  };
}

// Slow frames step more than once, so the layout settles in about the same time, within this much work a frame, or as
// much as drawing takes where that is longer.
const frameBudgetMs = 10;

/** Runs a layout on the scene's own thread, a little in each frame. */
export function layoutInFrames(now?: () => number): LayoutRunner {
  const layout = graphLayout(now);
  let stepped: number | null = null;
  return {
    tell: layout.tell,
    latest(time) {
      if (!layout.settling) {
        stepped = null;
        return null;
      }
      const since = stepped === null ? 0 : time - stepped;
      stepped = time;
      layout.step(since, Math.max(frameBudgetMs, since / 2));
      return layout.report();
    },
  };
}

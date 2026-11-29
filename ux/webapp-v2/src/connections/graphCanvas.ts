import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';

import type { Graph, GraphNode } from './graph';

type Body = SimulationNodeDatum & { id: string; node: GraphNode; radius: number };
type Tie = SimulationLinkDatum<Body>;
type View = { x: number; y: number; k: number };
type Point = { x: number; y: number };
type Gesture = { pointerId: number; start: Point; last: Point; moved: boolean; body: Body | null };
type Palette = { edge: string; ink: string; card: string; plain: string; unwritten: string; font: string };

const minZoom = 0.1;
const maxZoom = 16;
const fitZoom = 4;
const fitPadding = 60;
const follow = 0.12;
const dragSlop = 3;
const frameMs = 1000 / 60;
// Slow frames tick more than once, so the layout settles in about the same time, within this much work a frame.
const maxTicks = 8;
const tickBudgetMs = 10;
// Labels fade in between these zooms, so a large graph reads as its shape first.
const labelsFrom = 1.5;
const labelsFull = 3;

// Hubs grow by the square root of their links, so one with dozens stays in proportion.
const radiusOf = (node: GraphNode) => 2 + Math.sqrt(node.linked.length) * 0.6;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

const structure = (graph: Graph) =>
  JSON.stringify([graph.nodes.map((node) => node.id), graph.links.map((link) => [link.source, link.target])]);

function palette(element: Element): Palette {
  const style = getComputedStyle(element);
  const value = (name: string) => style.getPropertyValue(name).trim();
  return {
    edge: value('--color-strong-border'),
    ink: value('--color-ink'),
    card: value('--color-card'),
    plain: value('--color-strong-border'),
    unwritten: value('--color-secondary'),
    font: value('--font-body') || 'sans-serif',
  };
}

function fitted(bodies: Body[], width: number, height: number): View {
  if (bodies.length === 0) return { x: width / 2, y: height / 2, k: 1 };
  const xs = bodies.map((body) => body.x ?? 0);
  const ys = bodies.map((body) => body.y ?? 0);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = clamp(
    Math.min((width - fitPadding * 2) / Math.max(maxX - minX, 1), (height - fitPadding * 2) / Math.max(maxY - minY, 1), fitZoom),
    minZoom,
    maxZoom,
  );
  return { x: width / 2 - ((minX + maxX) / 2) * k, y: height / 2 - ((minY + maxY) / 2) * k, k };
}

function shortened(context: CanvasRenderingContext2D, text: string, width: number) {
  if (context.measureText(text).width <= width) return text;
  let end = text.length;
  while (end > 1 && context.measureText(`${text.slice(0, end)}…`).width > width) end--;
  return `${text.slice(0, end)}…`;
}

export type GraphCanvas = {
  show(graph: Graph): void;
  zoom(factor: number): void;
  fit(): void;
  /** Marks a note as the keyboard's, bringing it into view, or none. */
  focus(id: string | null): void;
  destroy(): void;
};

/** Lays the graph out with d3-force on `canvas`, and pans, zooms and drags it under the pointer. */
export function graphCanvas(canvas: HTMLCanvasElement, onOpen: (node: GraphNode) => void): GraphCanvas {
  const context = canvas.getContext('2d');
  let colours = palette(canvas);
  let bodies: Body[] = [];
  let ties: Tie[] = [];
  let shape = '';
  let simulation: Simulation<Body, Tie> | null = null;
  let view: View = { x: 0, y: 0, k: 1 };
  let size = { width: 0, height: 0 };
  let following = false;
  let viewed = false;
  let hovered: Body | null = null;
  let focused: Body | null = null;
  let gesture: Gesture | null = null;
  let frame = 0;
  let ticked = 0;

  const settling = () => !!simulation && simulation.alpha() >= simulation.alphaMin();

  function draw() {
    if (!context || size.width === 0) return;
    const ratio = window.devicePixelRatio || 1;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    if (!viewed) return;

    const active = hovered ?? focused;
    const near = new Set<Body>(active ? [active] : []);
    for (const tie of ties) {
      if (tie.source === active) near.add(tie.target as Body);
      if (tie.target === active) near.add(tie.source as Body);
    }
    const { x, y, k } = view;
    context.translate(x, y);
    context.scale(k, k);

    const edges = (hot: boolean) => {
      context.beginPath();
      for (const tie of ties) {
        const [source, target] = [tie.source as Body, tie.target as Body];
        if ((source === active || target === active) !== hot) continue;
        context.moveTo(source.x ?? 0, source.y ?? 0);
        context.lineTo(target.x ?? 0, target.y ?? 0);
      }
      context.stroke();
    };
    context.strokeStyle = colours.edge;
    context.lineWidth = 1.5 / k;
    edges(false);
    if (active) {
      context.strokeStyle = colours.ink;
      context.lineWidth = 2 / k;
      edges(true);
    }

    for (const body of bodies) {
      context.globalAlpha = active && !near.has(body) ? 0.55 : 1;
      context.beginPath();
      context.arc(body.x ?? 0, body.y ?? 0, body.radius, 0, Math.PI * 2);
      context.fillStyle = body.node.unwritten ? colours.card : (body.node.color ?? colours.plain);
      context.fill();
      context.lineWidth = 1.5 / k;
      if (body.node.unwritten) {
        context.setLineDash([3 / k, 2 / k]);
        context.strokeStyle = colours.unwritten;
        context.stroke();
        context.setLineDash([]);
      } else {
        context.globalAlpha *= 0.35;
        context.strokeStyle = colours.ink;
        context.stroke();
      }
      if (body === active) {
        context.globalAlpha = 1;
        context.beginPath();
        context.arc(body.x ?? 0, body.y ?? 0, body.radius + 4 / k, 0, Math.PI * 2);
        context.strokeStyle = colours.ink;
        context.lineWidth = 2 / k;
        context.stroke();
      }
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const shown = clamp((k - labelsFrom) / (labelsFull - labelsFrom), 0, 1);
    for (const body of bodies) {
      if (body !== active && shown === 0) continue;
      const left = x + (body.x ?? 0) * k;
      const top = y + ((body.y ?? 0) + body.radius) * k + 6;
      if (left < -100 || left > size.width + 100 || top < -20 || top > size.height + 20) continue;
      context.font = `${body === active ? 800 : 600} 12px ${colours.font}`;
      const text = shortened(context, body.node.title, 180);
      const width = context.measureText(text).width + 12;
      context.globalAlpha = body === active ? 1 : shown * (active && !near.has(body) ? 0.55 : 1);
      context.fillStyle = colours.card;
      context.globalAlpha *= 0.9;
      context.beginPath();
      context.roundRect(left - width / 2, top, width, 18, 6);
      context.fill();
      context.globalAlpha /= 0.9;
      context.fillStyle = colours.ink;
      context.fillText(text, left, top + 9);
    }
    context.globalAlpha = 1;
  }

  function step(time: number) {
    frame = 0;
    const moving = settling();
    if (moving) {
      const owed = ticked ? clamp(Math.round((time - ticked) / frameMs), 1, maxTicks) : 1;
      const start = performance.now();
      for (let i = 0; i < owed && (i === 0 || performance.now() - start < tickBudgetMs); i++) simulation!.tick();
    }
    ticked = moving ? time : 0;
    if (following && size.width > 0) {
      const target = fitted(bodies, size.width, size.height);
      view = viewed
        ? { x: view.x + (target.x - view.x) * follow, y: view.y + (target.y - view.y) * follow, k: view.k + (target.k - view.k) * follow }
        : target;
      viewed = true;
    }
    if (!moving) following = false;
    canvas.setAttribute('aria-busy', String(moving));
    draw();
    if (moving) schedule();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(step);
  }

  const toGraph = (point: Point): Point => ({ x: (point.x - view.x) / view.k, y: (point.y - view.y) / view.k });

  function bodyAt(point: Point) {
    if (!viewed) return null;
    const at = toGraph(point);
    for (let i = bodies.length - 1; i >= 0; i--) {
      const body = bodies[i]!;
      const reach = body.radius + 4 / view.k;
      if (((body.x ?? 0) - at.x) ** 2 + ((body.y ?? 0) - at.y) ** 2 <= reach * reach) return body;
    }
    return null;
  }

  const local = (event: PointerEvent | WheelEvent): Point => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  function zoomAt(point: Point, factor: number) {
    const k = clamp(view.k * factor, minZoom, maxZoom);
    view = { x: point.x - (point.x - view.x) * (k / view.k), y: point.y - (point.y - view.y) * (k / view.k), k };
    following = false;
    viewed = true;
    draw();
  }

  function hover(body: Body | null) {
    if (body === hovered) return;
    hovered = body;
    canvas.style.cursor = body ? 'pointer' : 'grab';
    draw();
  }

  // A second finger or pen is ignored until the first lifts.
  const ours = (event: PointerEvent) => gesture?.pointerId === event.pointerId;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || gesture) return;
    const point = local(event);
    const body = bodyAt(point);
    gesture = { pointerId: event.pointerId, start: point, last: point, moved: false, body };
    canvas.setPointerCapture(event.pointerId);
    if (body) {
      body.fx = body.x;
      body.fy = body.y;
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    const point = local(event);
    if (!gesture) return hover(bodyAt(point));
    if (!ours(event)) return;
    if (!gesture.moved && Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) <= dragSlop) return;
    gesture.moved = true;
    following = false;
    if (gesture.body) {
      const at = toGraph(point);
      gesture.body.fx = gesture.body.x = at.x;
      gesture.body.fy = gesture.body.y = at.y;
      simulation?.alphaTarget(0.3);
      if (!settling()) simulation?.alpha(0.3);
      canvas.style.cursor = 'grabbing';
      schedule();
    } else {
      view = { ...view, x: view.x + point.x - gesture.last.x, y: view.y + point.y - gesture.last.y };
      draw();
    }
    gesture.last = point;
  };

  function release(event: PointerEvent) {
    if (!ours(event)) return null;
    const done = gesture;
    gesture = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (!done?.body) return null;
    done.body.fx = null;
    done.body.fy = null;
    simulation?.alphaTarget(0);
    canvas.style.cursor = 'pointer';
    return done;
  }

  const onPointerUp = (event: PointerEvent) => {
    const done = release(event);
    if (done?.body && !done.moved) onOpen(done.body.node);
  };

  const onPointerCancel = (event: PointerEvent) => void release(event);

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 0.05 : event.deltaMode === 2 ? 1 : 0.002;
    zoomAt(local(event), 2 ** (-event.deltaY * scale * (event.ctrlKey ? 5 : 1)));
  };

  const onLeave = () => {
    if (!gesture) hover(null);
  };

  const resized = new ResizeObserver(() => {
    const box = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    if (viewed) view = { ...view, x: view.x + (box.width - size.width) / 2, y: view.y + (box.height - size.height) / 2 };
    size = { width: box.width, height: box.height };
    if (!viewed && bodies.length > 0) {
      following = true;
      return schedule();
    }
    draw();
  });
  resized.observe(canvas);

  const themed = new MutationObserver(() => {
    colours = palette(canvas);
    draw();
  });
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('lostpointercapture', onPointerCancel);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  return {
    show(graph) {
      const byId = new Map(graph.nodes.map((node) => [node.id, node]));
      const next = structure(graph);
      if (next === shape) {
        for (const body of bodies) {
          body.node = byId.get(body.id)!;
          body.radius = radiusOf(body.node);
        }
        return draw();
      }
      const before = new Map(bodies.map((body) => [body.id, body]));
      const sameNotes = before.size === graph.nodes.length && graph.nodes.every((node) => before.has(node.id));
      const golden = Math.PI * (3 - Math.sqrt(5));
      // Notes new to the graph start on a sunflower spiral, so the first layout unfolds the same way each time.
      bodies = graph.nodes.map((node, i) => {
        const kept = before.get(node.id);
        const spiral = 10 * Math.sqrt(0.5 + i);
        return {
          id: node.id,
          node,
          radius: radiusOf(node),
          x: kept?.fx ?? kept?.x ?? spiral * Math.cos(i * golden),
          y: kept?.fy ?? kept?.y ?? spiral * Math.sin(i * golden),
          vx: kept?.vx ?? 0,
          vy: kept?.vy ?? 0,
          fx: kept?.fx,
          fy: kept?.fy,
        };
      });
      ties = graph.links.map((link) => ({ source: link.source, target: link.target }));
      shape = next;
      const now = (body: Body | null) => (body ? (bodies.find((each) => each.id === body.id) ?? null) : null);
      hovered = now(hovered);
      focused = now(focused);
      if (gesture?.body) {
        gesture.body = now(gesture.body);
        // A press on a note that has gone ends there.
        if (!gesture.body) gesture = null;
      }
      simulation?.stop();
      simulation = forceSimulation(bodies)
        .velocityDecay(0.25)
        .force('link', forceLink<Body, Tie>(ties).id((body) => body.id).distance(30))
        .force('charge', forceManyBody().strength(-80))
        .force('x', forceX(0).strength(0.15))
        .force('y', forceY(0).strength(0.15))
        .force('collide', forceCollide<Body>((body) => body.radius + 3).iterations(3))
        .alpha(before.size === 0 ? 1 : 0.3)
        .stop();
      if (!sameNotes && !gesture) following = true;
      schedule();
    },
    zoom(factor) {
      zoomAt({ x: size.width / 2, y: size.height / 2 }, factor);
    },
    fit() {
      view = fitted(bodies, size.width, size.height);
      following = false;
      viewed = true;
      draw();
    },
    focus(id) {
      focused = id === null ? null : (bodies.find((body) => body.id === id) ?? null);
      // The note marked is the one the pointer or the keyboard came to last.
      if (focused) hovered = null;
      if (focused && viewed) {
        const left = view.x + (focused.x ?? 0) * view.k;
        const top = view.y + (focused.y ?? 0) * view.k;
        if (left < 0 || left > size.width || top < 0 || top > size.height) {
          view = { ...view, x: size.width / 2 - (focused.x ?? 0) * view.k, y: size.height / 2 - (focused.y ?? 0) * view.k };
          following = false;
        }
      }
      draw();
    },
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      simulation?.stop();
      resized.disconnect();
      themed.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('lostpointercapture', onPointerCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
    },
  };
}

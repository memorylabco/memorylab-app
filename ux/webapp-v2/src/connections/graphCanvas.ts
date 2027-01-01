import {
  graphScene,
  placeNames,
  type DeckBody,
  type Graph,
  type GraphAction,
  type GraphBody,
  type GraphPlace,
  type GraphScene,
  type PlacedName,
  type Point,
} from '@memorylab/core';

import { layoutInWorker } from './layoutInWorker';

type Palette = { edge: string; ink: string; card: string; plain: string; unwritten: string; font: string };

// Below this zoom only the marked notes are named, so a large graph reads as its shape first.
const namesFrom = 1;
const nameWidth = 180;
const namePadding = 6;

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

function shortened(context: CanvasRenderingContext2D, text: string, width: number) {
  if (context.measureText(text).width <= width) return text;
  let end = text.length;
  while (end > 1 && context.measureText(`${text.slice(0, end)}…`).width > width) end--;
  return `${text.slice(0, end)}…`;
}

export type GraphCanvas = Pick<GraphScene, 'show' | 'zoom' | 'fit' | 'focus' | 'select' | 'openDeck' | 'place'> & { destroy(): void };

/**
 * Draws the graph's scene on `canvas`, from the place another was left if given one, and passes the pointer's presses,
 * moves and wheel to it. `onGrouped` hears whether decks show in place of notes, each time that changes.
 */
export function graphCanvas(
  canvas: HTMLCanvasElement,
  onAction: (action: GraphAction) => void,
  onGrouped: (grouped: boolean) => void,
  place?: GraphPlace,
): GraphCanvas {
  const context = canvas.getContext('2d');
  let colours = palette(canvas);
  let size = { width: 0, height: 0 };
  let frame = 0;
  // Each title as it is written, by its weight, so its width is measured once.
  const written = new Map<string, { text: string; width: number }>();
  let named = new Set<string>();
  let grouped = false;
  const nameFont = (weight: number) => `${weight} 12px ${colours.font}`;
  const layout = layoutInWorker();
  const scene = graphScene({ onChange: schedule, layout, place });

  function draw() {
    if (!context || size.width === 0) return;
    const ratio = window.devicePixelRatio || 1;
    context.globalAlpha = 1;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    if (!scene.viewed) return;
    if (scene.grouped) return drawDecks(context, ratio);

    const { bodies, ties, active, near } = scene;
    const { x, y, k } = scene.view;
    const marked = new Set([scene.selected, scene.focusedLine].filter((tie) => tie !== null));
    const ends = new Set<GraphBody>([...marked].flatMap((tie) => [tie.source, tie.target]));
    const hot = (tie: (typeof ties)[number]) => (active ? tie.source === active || tie.target === active : false);
    context.translate(x, y);
    context.scale(k, k);

    const edges = (which: (tie: (typeof ties)[number]) => boolean, colour: string, width: number) => {
      context.beginPath();
      for (const tie of ties) {
        if (!which(tie)) continue;
        context.moveTo(tie.source.x, tie.source.y);
        context.lineTo(tie.target.x, tie.target.y);
      }
      context.strokeStyle = colour;
      context.lineWidth = width / k;
      context.stroke();
    };
    edges((tie) => !hot(tie) && !marked.has(tie), colours.edge, 1.5);
    if (active) edges(hot, colours.ink, 2);
    if (marked.size > 0) edges((tie) => marked.has(tie), colours.ink, 3);

    for (const body of bodies) {
      context.globalAlpha = near.size > 0 && !near.has(body) ? 0.55 : 1;
      context.beginPath();
      context.arc(body.x, body.y, body.radius, 0, Math.PI * 2);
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
      if (body === active || ends.has(body)) {
        context.globalAlpha = 1;
        context.beginPath();
        context.arc(body.x, body.y, body.radius + 4 / k, 0, Math.PI * 2);
        context.strokeStyle = colours.ink;
        context.lineWidth = 2 / k;
        context.stroke();
      }
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawNames((body) => body === active || ends.has(body));
  }

  function drawDecks(context: CanvasRenderingContext2D, ratio: number) {
    const { decks, deckTies, activeDeck, nearDecks } = scene;
    const { x, y, k } = scene.view;
    const faded = (deck: DeckBody) => nearDecks.size > 0 && !nearDecks.has(deck);
    context.translate(x, y);
    context.scale(k, k);
    // The heaviest lines are drawn last, over the many light ones.
    for (const { source, target, weight } of [...deckTies].sort((a, b) => a.weight - b.weight)) {
      const hot = source === activeDeck || target === activeDeck;
      // Most decks of a large library are linked to most others by a few notes, and those lines would hide the rest.
      context.globalAlpha = hot ? 1 : (0.3 + weight * 0.7) * (activeDeck ? 0.3 : 1);
      context.beginPath();
      context.moveTo(source.x, source.y);
      context.lineTo(target.x, target.y);
      context.strokeStyle = hot ? colours.ink : colours.edge;
      context.lineWidth = (1 + weight * 9) / k;
      context.stroke();
    }
    for (const deck of decks) {
      context.globalAlpha = faded(deck) ? 0.55 : 1;
      context.beginPath();
      context.arc(deck.x, deck.y, deck.radius, 0, Math.PI * 2);
      context.fillStyle = deck.group.color ?? colours.plain;
      context.fill();
      context.strokeStyle = deck === activeDeck ? colours.ink : colours.card;
      context.lineWidth = 2 / k;
      context.stroke();
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const byId = new Map(decks.map((deck) => [deck.id, deck]));
    const weightOf = (deck: DeckBody) => (deck === activeDeck ? 800 : 600);
    const placed = placeNames(
      decks.map((deck) => ({
        id: deck.id,
        x: x + deck.x * k,
        y: y + deck.y * k,
        radius: deck.radius * k,
        width: nameOf(deck.group.title, weightOf(deck)).width,
        must: deck === activeDeck,
        across: true,
      })),
      size,
      coveredByControls(),
    );
    for (const each of placed) {
      const deck = byId.get(each.id)!;
      writeName(each, nameOf(deck.group.title, weightOf(deck)).text, weightOf(deck), faded(deck));
    }
  }

  function nameOf(title: string, weight: number) {
    const key = `${weight} ${title}`;
    let name = written.get(key);
    if (!name) {
      context!.font = nameFont(weight);
      const text = shortened(context!, title, nameWidth);
      name = { text, width: context!.measureText(text).width + namePadding * 2 };
      written.set(key, name);
    }
    return name;
  }

  function drawNames(marked: (body: GraphBody) => boolean) {
    const { near, settling } = scene;
    const { x, y, k } = scene.view;
    // While notes move, no more names appear, or they would flicker as the notes pass each other.
    const shows = (body: GraphBody) => marked(body) || (k >= namesFrom && (!settling || named.has(body.id)));
    if (!scene.bodies.some(shows)) return named.clear();
    const inView = scene.bodies
      .map((body) => ({ body, x: x + body.x * k, y: y + body.y * k, radius: body.radius * k }))
      .filter(({ x, y, radius }) => {
        const reach = radius + 10;
        return x > -reach && x < size.width + reach && y > -reach && y < size.height + reach;
      })
      .sort((a, b) => b.body.radius - a.body.radius);
    const weightOf = (body: GraphBody) => (marked(body) ? 800 : 600);
    const placed = placeNames(
      inView.map(({ body, ...at }) => ({
        ...at,
        id: body.id,
        width: shows(body) ? nameOf(body.node.title, weightOf(body)).width : undefined,
        must: marked(body),
      })),
      size,
      coveredByControls(),
    );
    named = new Set(placed.map(({ id }) => id));

    const bodies = new Map(inView.map(({ body }) => [body.id, body]));
    for (const each of placed) {
      const body = bodies.get(each.id)!;
      const { text } = nameOf(body.node.title, weightOf(body));
      writeName(each, text, weightOf(body), near.size > 0 && !near.has(body) && !marked(body));
    }
  }

  /** What is over the graph, and hides what is drawn under it. */
  function coveredByControls() {
    const { left: canvasLeft, top: canvasTop } = canvas.getBoundingClientRect();
    return [...canvas.parentElement!.querySelectorAll('[data-over-graph]')].map((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return { left: left - canvasLeft, right: right - canvasLeft, top: top - canvasTop, bottom: bottom - canvasTop };
    });
  }

  function writeName({ left, top, width, height }: PlacedName, text: string, weight: number, faded: boolean) {
    context!.textAlign = 'center';
    context!.textBaseline = 'middle';
    context!.font = nameFont(weight);
    context!.globalAlpha = faded ? 0.55 : 1;
    context!.fillStyle = colours.card;
    context!.beginPath();
    context!.roundRect(left, top, width, height, 6);
    context!.fill();
    context!.fillStyle = colours.ink;
    context!.fillText(text, left + width / 2, top + height / 2);
  }

  function step(time: number) {
    frame = 0;
    const moving = scene.frame(time);
    canvas.setAttribute('aria-busy', String(moving));
    canvas.style.cursor = scene.dragging ? 'grabbing' : scene.under ? 'pointer' : 'grab';
    draw();
    if (scene.grouped !== grouped) onGrouped((grouped = scene.grouped));
    if (moving) schedule();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(step);
  }

  const local = (event: PointerEvent | WheelEvent): Point => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    scene.press(event.pointerId, local(event));
    canvas.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent) => scene.move(event.pointerId, local(event));

  const onPointerUp = (event: PointerEvent) => {
    const action = scene.release(event.pointerId, local(event));
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (action) onAction(action);
  };

  const onPointerCancel = (event: PointerEvent) => scene.cancel(event.pointerId);

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 0.05 : event.deltaMode === 2 ? 1 : 0.002;
    scene.zoomAt(local(event), 2 ** (-event.deltaY * scale * (event.ctrlKey ? 5 : 1)));
  };

  const onLeave = () => scene.leave();

  const resized = new ResizeObserver(() => {
    const box = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    size = { width: box.width, height: box.height };
    scene.resize(box.width, box.height);
  });
  resized.observe(canvas);

  const themed = new MutationObserver(() => {
    colours = palette(canvas);
    schedule();
  });
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // jsdom has no fonts. Names measured before the font loaded have the width of the one that stood in for it.
  const onFonts = () => {
    written.clear();
    schedule();
  };
  document.fonts?.addEventListener('loadingdone', onFonts);

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('lostpointercapture', onPointerCancel);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  return {
    show: scene.show,
    zoom: scene.zoom,
    fit: scene.fit,
    focus: scene.focus,
    select: scene.select,
    openDeck: scene.openDeck,
    place: scene.place,
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      layout.end();
      resized.disconnect();
      themed.disconnect();
      document.fonts?.removeEventListener('loadingdone', onFonts);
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

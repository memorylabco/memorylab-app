import { graphScene, type Graph, type GraphAction, type GraphBody, type GraphPlace, type GraphScene, type Point } from '@memorylab/core';

type Palette = { edge: string; ink: string; card: string; plain: string; unwritten: string; font: string };

// Labels fade in between these zooms, so a large graph reads as its shape first.
const labelsFrom = 1.5;
const labelsFull = 3;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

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

export type GraphCanvas = Pick<GraphScene, 'show' | 'zoom' | 'fit' | 'focus' | 'select' | 'place'> & { destroy(): void };

/**
 * Draws the graph's scene on `canvas`, from the place another was left if given one, and passes the pointer's presses,
 * moves and wheel to it.
 */
export function graphCanvas(canvas: HTMLCanvasElement, onAction: (action: GraphAction) => void, place?: GraphPlace): GraphCanvas {
  const context = canvas.getContext('2d');
  let colours = palette(canvas);
  let size = { width: 0, height: 0 };
  let frame = 0;
  const scene = graphScene({ onChange: schedule, now: () => performance.now(), place });

  function draw() {
    if (!context || size.width === 0) return;
    const ratio = window.devicePixelRatio || 1;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    if (!scene.viewed) return;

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
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const shown = clamp((k - labelsFrom) / (labelsFull - labelsFrom), 0, 1);
    for (const body of bodies) {
      const labelled = body === active || ends.has(body);
      if (!labelled && shown === 0) continue;
      const left = x + body.x * k;
      const top = y + (body.y + body.radius) * k + 6;
      if (left < -100 || left > size.width + 100 || top < -20 || top > size.height + 20) continue;
      context.font = `${labelled ? 800 : 600} 12px ${colours.font}`;
      const text = shortened(context, body.node.title, 180);
      const width = context.measureText(text).width + 12;
      context.globalAlpha = labelled ? 1 : shown * (near.size > 0 && !near.has(body) ? 0.55 : 1);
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
    const moving = scene.frame(time);
    canvas.setAttribute('aria-busy', String(moving));
    canvas.style.cursor = scene.dragging ? 'grabbing' : scene.under ? 'pointer' : 'grab';
    draw();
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
    place: scene.place,
    destroy() {
      if (frame) cancelAnimationFrame(frame);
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

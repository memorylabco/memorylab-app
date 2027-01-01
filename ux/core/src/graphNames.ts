import type { Point } from './graphScene';

export type NoteToName = Point & {
  id: string;
  /** How far the note's dot reaches from its centre. */
  radius: number;
  /** The width the name is drawn in, or none when it isn't to show, and only its note is in the way of others. */
  width?: number;
  /** Whether the name shows whatever is in its way, as the one pointed at does. */
  must?: boolean;
  /** Whether the name can go across the dot, if the dot is large enough to show around it. */
  across?: boolean;
};

export type PlacedName = { id: string; left: number; top: number; width: number; height: number };

export type Box = { left: number; top: number; right: number; bottom: number };

const height = 18;
const gap = 6;
const cell = 48;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

/** Boxes on the screen, kept by the cells they touch, so a box is checked only against those near it. */
function boxes() {
  const cells = new Map<number, Box[]>();
  const near = (box: Box, visit: (key: number) => boolean) => {
    for (let column = Math.floor(box.left / cell); column <= Math.floor(box.right / cell); column++) {
      for (let row = Math.floor(box.top / cell); row <= Math.floor(box.bottom / cell); row++) {
        if (visit(column * 65536 + row)) return true;
      }
    }
    return false;
  };
  return {
    add(box: Box) {
      near(box, (key) => {
        const kept = cells.get(key);
        if (kept) kept.push(box);
        else cells.set(key, [box]);
        return false;
      });
    },
    meets: (box: Box, except?: Box) =>
      near(
        box,
        (key) =>
          cells
            .get(key)
            ?.some((other) => other !== except && box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom) ??
          false,
      ),
  };
}

type Size = { width: number; height: number };

const inside = (box: Box, size: Size) => box.left >= 0 && box.right <= size.width && box.top >= 0 && box.bottom <= size.height;

const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The nearest place to a note for a name that must show where neither place beside the note is free, off the `marked` dots if possible. */
function nearestFree(note: NoteToName, width: number, size: Size, dot: Box, marked: readonly Box[], free: (box: Box) => boolean): Box | undefined {
  const middle = note.y - height / 2;
  const lefts = [note.x - width / 2, dot.right + gap, dot.left - gap - width].map((left) => clamp(left, 0, size.width - width));
  let best: { box: Box; cost: number } | undefined;
  for (let top = middle % gap; top + height <= size.height; top += gap) {
    for (const left of lefts) {
      const box = { left, right: left + width, top, bottom: top + height };
      if (top < 0 || !free(box)) continue;
      const cost = Math.abs(left - lefts[0]!) + Math.abs(top - middle) + marked.filter((each) => overlap(box, each)).length * (size.width + size.height);
      if (!best || cost < best.cost) best = { box, cost };
    }
  }
  return best?.box;
}

/**
 * Where the names of notes go on a screen, in its points: each under its note, or above it, or across it, clear of every other name and
 * note, and of what `covered` hides. A name with no room is left out, and the notes earlier in the list are named first.
 */
export function placeNames(notes: readonly NoteToName[], size: Size, covered: readonly Box[] = []): PlacedName[] {
  const screen = { left: 0, top: 0, right: size.width, bottom: size.height };
  const written = boxes();
  for (const box of covered) written.add(box);
  const dotted = boxes();
  const dots = new Map<NoteToName, Box>();
  for (const note of notes) {
    // The pointer reaches a note from just outside it, so one that must show can be just off the screen.
    const reach = note.radius + (note.must ? gap : 0);
    if (!overlap({ left: note.x - reach, right: note.x + reach, top: note.y - reach, bottom: note.y + reach }, screen)) continue;
    const dot = { left: note.x - note.radius, right: note.x + note.radius, top: note.y - note.radius, bottom: note.y + note.radius };
    dots.set(note, dot);
    dotted.add(dot);
  }

  const inView = [...dots.keys()];
  const marked = inView.filter((each) => each.must).map((each) => dots.get(each)!);
  const placed: PlacedName[] = [];
  for (const note of [...inView.filter((each) => each.must), ...inView.filter((each) => !each.must)]) {
    const { width } = note;
    if (width === undefined) continue;
    const dot = dots.get(note)!;
    const left = clamp(note.x - width / 2, 0, size.width - width);
    const at = (top: number): Box => ({ left, right: left + width, top, bottom: top + height });
    const beside = [at(dot.bottom + gap), at(dot.top - gap - height)].filter((box) => inside(box, size));
    // A note that fills the screen has its name on it.
    const spots = beside.length > 0 ? beside : [at(clamp(note.y - height / 2, 0, size.height - height))];
    const across = at(note.y - height / 2);
    if (note.across && note.radius * 2 > height * 1.5 && inside(across, size)) spots.push(across);
    const box =
      spots.find((spot) => !written.meets(spot) && !dotted.meets(spot, dot)) ??
      (note.must ? nearestFree(note, width, size, dot, marked, (spot) => !written.meets(spot)) : undefined);
    if (!box) continue;
    written.add(box);
    placed.push({ id: note.id, left: box.left, top: box.top, width, height });
  }
  return placed;
}

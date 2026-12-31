import type { Point } from './graphScene';

export type NoteToName = Point & {
  id: string;
  /** How far the note's dot reaches from its centre. */
  radius: number;
  /** The width the name is drawn in, or none when it isn't to show, and only its note is in the way of others. */
  width?: number;
  /** Whether the name shows whatever is in its way, as the one pointed at does. */
  must?: boolean;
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

/**
 * Where the names of notes go on a screen, in its points: each under its note, or above it, clear of every other name and
 * note, and of what `covered` hides. A name with no room is left out, and the notes earlier in the list are named first.
 */
export function placeNames(notes: readonly NoteToName[], size: { width: number; height: number }, covered: readonly Box[] = []): PlacedName[] {
  const inView = notes.filter(({ x, y }) => x >= 0 && x <= size.width && y >= 0 && y <= size.height);
  const written = boxes();
  for (const box of covered) written.add(box);
  const dotted = boxes();
  const dots = new Map<NoteToName, Box>();
  for (const note of inView) {
    const { x, y, radius } = note;
    const dot = { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
    dots.set(note, dot);
    dotted.add(dot);
  }

  const placed: PlacedName[] = [];
  for (const note of [...inView.filter((each) => each.must), ...inView.filter((each) => !each.must)]) {
    const { width } = note;
    if (width === undefined) continue;
    const left = clamp(note.x - width / 2, 0, size.width - width);
    const at = (top: number): Box => ({ left, right: left + width, top, bottom: top + height });
    const spots = [at(note.y + note.radius + gap), at(note.y - note.radius - gap - height)].filter((box) => box.top >= 0 && box.bottom <= size.height);
    const free = spots.filter((spot) => !written.meets(spot));
    const box = free.find((spot) => !dotted.meets(spot, dots.get(note))) ?? (note.must ? (free[0] ?? spots[0]) : undefined);
    if (!box) continue;
    written.add(box);
    placed.push({ id: note.id, left: box.left, top: box.top, width, height });
  }
  return placed;
}

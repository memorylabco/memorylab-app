import { describe, expect, it } from 'vitest';

import { placeNames, type NameToPlace, type PlacedName } from './graphNames';

const size = { width: 800, height: 600 };

const name = (id: string, x: number, y: number, more: Partial<NameToPlace> = {}): NameToPlace => ({ id, x, y, radius: 5, width: 100, ...more });

const box = (placed: PlacedName) => ({ left: placed.left, right: placed.left + placed.width, top: placed.top, bottom: placed.top + placed.height });
const touching = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const ids = (placed: PlacedName[]) => placed.map((each) => each.id).sort();

/** Notes scattered the same way each run. */
function scattered(count: number) {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return Array.from({ length: count }, (_, i) => name(`n${i}`, random() * size.width, random() * size.height, { width: 40 + random() * 150 }));
}

describe('placeNames', () => {
  it('puts a name under its note, centred on it', () => {
    const [placed] = placeNames([name('a', 400, 300)], size);

    expect(placed!.left + placed!.width / 2).toBe(400);
    expect(placed!.top).toBeGreaterThan(305);
    expect(placed!.top).toBeLessThan(320);
  });

  it('leaves no name over another, or over another note', () => {
    const notes = scattered(300);

    const placed = placeNames(notes, size);

    expect(placed.length).toBeGreaterThan(10);
    for (const [i, a] of placed.entries()) {
      for (const b of placed.slice(i + 1)) expect(touching(box(a), box(b)), `${a.id} over ${b.id}`).toBe(false);
      for (const note of notes) {
        const dot = { left: note.x - note.radius, right: note.x + note.radius, top: note.y - note.radius, bottom: note.y + note.radius };
        if (note.id !== a.id) expect(touching(box(a), dot), `${a.id} over the note ${note.id}`).toBe(false);
      }
    }
  });

  it('keeps the names that come first where there is no room for all', () => {
    const crowd = ['a', 'b', 'c', 'd'].map((id, i) => name(id, 400 + i * 12, 300));

    expect(ids(placeNames(crowd, size))).toContain('a');
    expect(ids(placeNames([...crowd].reverse(), size))).toContain('d');
    expect(placeNames(crowd, size).length).toBeLessThan(4);
  });

  it('puts a name above its note when there is no room under it', () => {
    const placed = placeNames([name('a', 400, 300), name('b', 460, 300)], size);

    expect(ids(placed)).toEqual(['a', 'b']);
    expect(placed.find((each) => each.id === 'b')!.top).toBeLessThan(295);
  });

  it('always places a name that must show, and drops those in its way', () => {
    const crowd = [name('a', 400, 300), name('b', 402, 312, { must: true }), name('c', 398, 306)];

    expect(ids(placeNames(crowd, size))).toEqual(['b']);
  });

  it('keeps a name inside the screen when its note is near the edge, and places none for a note off it', () => {
    const placed = placeNames([name('left', 6, 300), name('right', 795, 300), name('bottom', 400, 596), name('off', -20, 300)], size);

    expect(ids(placed)).toEqual(['bottom', 'left', 'right']);
    for (const each of placed) {
      expect(box(each).left).toBeGreaterThanOrEqual(0);
      expect(box(each).right).toBeLessThanOrEqual(size.width);
      expect(box(each).bottom).toBeLessThanOrEqual(size.height);
    }
  });
});

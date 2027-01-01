import { describe, expect, it } from 'vitest';

import { placeNames, type NoteToName, type PlacedName } from './graphNames';

const size = { width: 800, height: 600 };

const note = (id: string, x: number, y: number, more: Partial<NoteToName> = {}): NoteToName => ({ id, x, y, radius: 5, width: 100, ...more });

const box = (placed: PlacedName) => ({ left: placed.left, right: placed.left + placed.width, top: placed.top, bottom: placed.top + placed.height });
const touching = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const ids = (placed: PlacedName[]) => placed.map((each) => each.id).sort();

/** Notes scattered the same way each run. */
function scattered(count: number) {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return Array.from({ length: count }, (_, i) => note(`n${i}`, random() * size.width, random() * size.height, { width: 40 + random() * 150 }));
}

describe('placeNames', () => {
  it('puts a name under its note, centred on it', () => {
    const [placed] = placeNames([note('a', 400, 300)], size);

    expect(placed!.left + placed!.width / 2).toBe(400);
    expect(placed!.top).toBeGreaterThan(305);
    expect(placed!.top).toBeLessThan(320);
  });

  it('puts a name across a dot large enough to show around it, where there is no room beside it and the dot may be written on', () => {
    const deck = note('deck', 400, 300, { radius: 20, width: 60, across: true });
    const crowded = [note('over', 400, 268, { width: undefined }), note('under', 400, 332, { width: undefined })];

    const [placed] = placeNames([deck, ...crowded], size);
    expect(placed).toMatchObject({ id: 'deck', left: 370, top: 291 });

    expect(placeNames([{ ...deck, across: false }, ...crowded], size)).toEqual([]);
    expect(placeNames([{ ...deck, radius: 10 }, note('over', 400, 278, { width: undefined }), note('under', 400, 322, { width: undefined })], size)).toEqual([]);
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
    const crowd = ['a', 'b', 'c', 'd'].map((id, i) => note(id, 400 + i * 12, 300));

    expect(ids(placeNames(crowd, size))).toContain('a');
    expect(ids(placeNames([...crowd].reverse(), size))).toContain('d');
    expect(placeNames(crowd, size).length).toBeLessThan(4);
  });

  it('puts a name above its note when there is no room under it', () => {
    const placed = placeNames([note('a', 400, 300), note('b', 460, 300)], size);

    expect(ids(placed)).toEqual(['a', 'b']);
    expect(placed.find((each) => each.id === 'b')!.top).toBeLessThan(295);
  });

  it('always places the names that must show, over other notes if it has to, but never over each other', () => {
    const column = Array.from({ length: 9 }, (_, i) => note(`n${i}`, 400, 260 + i * 10, { must: i === 4 || i === 5 }));

    const placed = placeNames(column, size);

    expect(ids(placed)).toEqual(expect.arrayContaining(['n4', 'n5']));
    for (const [i, a] of placed.entries()) for (const b of placed.slice(i + 1)) expect(touching(box(a), box(b)), `${a.id} over ${b.id}`).toBe(false);
  });

  it.each([
    ['two notes side by side at the top', [note('a', 400, 12, { width: 150, must: true }), note('b', 460, 12, { width: 150, must: true })]],
    ['a note beside the buttons', [note('a', 720, 527, { width: 150, must: true })]],
    ['a note bigger than the screen', [note('a', 400, 300, { radius: 310, must: true })]],
    ['a note half off the screen', [note('a', -2, 300, { must: true }), note('b', 300, 602, { must: true })]],
    ['a note under the buttons', [note('a', 765, 520, { width: 150, must: true })]],
  ])('places the names that must show whole and clear of each other and the buttons: %s', (_, notes) => {
    const buttons = { left: 744, right: 786, top: 451, bottom: 586 };

    const placed = placeNames(notes, size, [buttons]);

    expect(ids(placed)).toEqual(notes.map((each) => each.id));
    for (const [i, a] of placed.entries()) {
      expect(touching(box(a), buttons), `${a.id} under the buttons`).toBe(false);
      expect(box(a).left >= 0 && box(a).right <= size.width && box(a).top >= 0 && box(a).bottom <= size.height, `${a.id} cut off`).toBe(true);
      for (const b of placed.slice(i + 1)) expect(touching(box(a), box(b)), `${a.id} over ${b.id}`).toBe(false);
    }
  });

  it('leaves the other note that must show uncovered', () => {
    const crowd = [note('a', 400, 290, { must: true }), note('b', 450, 312, { must: true }), note('c', 455, 326), note('d', 445, 290)];

    const placed = placeNames(crowd, size);

    const dot = { left: 395, right: 405, top: 285, bottom: 295 };
    expect(touching(box(placed.find((each) => each.id === 'b')!), dot)).toBe(false);
  });

  it('names a note half off the screen, and one too big for its name to fit above or below', () => {
    expect(ids(placeNames([note('half', -2, 300)], size))).toEqual(['half']);
    expect(ids(placeNames([note('big', 400, 300, { radius: 310 })], size))).toEqual(['big']);
  });

  it('puts no name where the screen is covered', () => {
    const covered = [{ left: 350, right: 450, top: 306, bottom: 340 }];

    const [placed] = placeNames([note('a', 400, 300)], size, covered);
    expect(placed!.top).toBeLessThan(295);

    expect(placeNames([note('a', 400, 320)], size, covered)).toEqual([]);
  });

  it('keeps a name inside the screen when its note is near the edge, and places none for a note off it', () => {
    const placed = placeNames([note('left', 6, 300), note('right', 795, 300), note('bottom', 400, 596), note('off', -20, 300)], size);

    expect(ids(placed)).toEqual(['bottom', 'left', 'right']);
    for (const each of placed) {
      expect(box(each).left).toBeGreaterThanOrEqual(0);
      expect(box(each).right).toBeLessThanOrEqual(size.width);
      expect(box(each).bottom).toBeLessThanOrEqual(size.height);
    }
  });
});

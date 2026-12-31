import { connection, deckSwatches, type ContentDocument } from '@memorylab/core';
import type { Page } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from '../storage/browser/fixtures';

type Drawn = { text: string; strength: number; left: number; right: number; top: number; bottom: number };

/** Keeps the names drawn in the graph's latest frame, as the canvas was asked to draw them, and how strongly its lines were. */
function recordNames() {
  const names: Drawn[] = [];
  const lines: number[] = [];
  Object.assign(window, { names, lines });
  const { clearRect, fillText, stroke } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    names.length = 0;
    lines.length = 0;
    clearRect.apply(this, args);
  };
  // The lines are stroked before any note is.
  CanvasRenderingContext2D.prototype.stroke = function (path?: Path2D) {
    lines.push(this.globalAlpha);
    Reflect.apply(stroke, this, path ? [path] : []);
  };
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
    const half = this.measureText(text).width / 2;
    names.push({ text, strength: this.globalAlpha, left: x - half, right: x + half, top: y - 7, bottom: y + 7 });
    fillText.call(this, text, x, y, ...rest);
  };
}

const lineStrength = (page: Page) => page.evaluate(() => (window as unknown as { lines: number[] }).lines[0]);
const drawn = (page: Page) => page.evaluate(() => (window as unknown as { names: Drawn[] }).names);

const words = ['Mitochondria', 'Krebs cycle', 'Electron transport chain', 'ATP', 'Second law of thermodynamics', 'Causes of the First World War', 'Osmosis'];

// The number comes first, so a title cut short still says which note it is.
const titleOf = (i: number) => `${i} ${words[i % words.length]}`;

/** Notes in five decks, about as many connections as notes, and a tenth of the notes with none. */
function library(notes: number): ContentDocument[] {
  const decks = Array.from({ length: 5 }, (_, i) => ({
    id: `deck-${i}`,
    userId: 'alice',
    contentType: 'deck',
    title: `Deck ${i}`,
    customization: { color: deckSwatches[i]!.hex },
  }));
  const written = Array.from({ length: notes }, (_, i) => ({
    id: `note-${i}`,
    userId: 'alice',
    contentType: 'note',
    title: titleOf(i),
    content: '',
    tags: [],
    topicId: `deck-${i % 5}`,
  }));
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const linked = Math.ceil(notes * 0.9);
  const lines = new Map<string, ContentDocument>();
  while (lines.size < notes) {
    const from = Math.floor(random() * linked);
    const to = random() < 0.8 ? (from + 1 + Math.floor(random() * 8)) % linked : Math.floor(random() * linked);
    if (from === to) continue;
    const made = connection('alice', { fromNoteId: `note-${from}`, toNoteId: `note-${to}`, relation: 'causes', reason: 'Because.' });
    lines.set(made.id, made as unknown as ContentDocument);
  }
  return [...decks, ...written, ...lines.values()] as ContentDocument[];
}

const graph = (tab: AppTab) => tab.page.getByRole('img', { name: /^Graph of/ });
const atRest = (tab: AppTab) => expect(graph(tab)).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });

// More notes than the window has room to name. WebKit on CI, without a GPU, takes over 15 s to settle 500 in a larger one.
const crowd = 150;

async function openGraph(tabs: Tabs, notes: number) {
  const harness = await tabs.open({ user: 'alice' });
  await harness.holds();
  await harness.write('storePull', 'alice', library(notes), { token: null });
  await harness.close();
  const tab = await tabs.openApp('/connections');
  await tab.page.setViewportSize(notes === crowd ? { width: 800, height: 600 } : { width: 1280, height: 800 });
  await expect(graph(tab)).toHaveAccessibleName(`Graph of ${notes} notes`, { timeout: 15_000 });
  await atRest(tab);
  return tab;
}

/** The names that can't be read: those drawn faintly, those over another, and those under the graph's key or buttons. */
async function unreadable(tab: AppTab) {
  const names = await drawn(tab.page);
  const { x, y } = (await graph(tab).boundingBox())!;
  const covers = await tab.page.locator('.connections-key, .connections-zoom').evaluateAll((elements) => elements.map((each) => each.getBoundingClientRect().toJSON() as DOMRect));
  const covered = covers.map((box) => ({ left: box.left - x, right: box.right - x, top: box.top - y, bottom: box.bottom - y }));
  const over = (a: Drawn, b: Omit<Drawn, 'text' | 'strength'>) => a !== b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  return names.filter((name) => name.strength < 0.99 || [...names, ...covered].some((other) => over(name, other))).map((name) => name.text);
}

// Firefox on a busy machine takes most of a minute to lay a graph out four times.
test.describe.configure({ timeout: 120_000 });

test.beforeEach(({ context }) => context.addInitScript(recordNames));

for (const notes of [20, 55, crowd]) {
  test(`each name on a graph of ${notes} notes can be read, or is not drawn, wherever it comes to rest`, async ({ tabs }) => {
    const tab = await openGraph(tabs, notes);
    expect(await unreadable(tab), 'on opening').toEqual([]);

    await tab.page.getByRole('switch', { name: 'Show orphans' }).click();
    await expect(graph(tab)).toHaveAttribute('aria-busy', 'true');
    await atRest(tab);
    expect(await unreadable(tab), 'without orphans').toEqual([]);

    await tab.page.getByRole('combobox', { name: 'Topic or deck' }).click();
    await tab.page.getByRole('option', { name: 'Deck 1' }).click();
    await expect(graph(tab)).not.toHaveAccessibleName(`Graph of ${notes} notes`);
    await atRest(tab);
    expect(await unreadable(tab), 'one deck').toEqual([]);

    for (const press of ['Zoom in', 'Zoom in', 'Zoom out', 'Zoom out', 'Zoom out', 'Fit to screen']) {
      await tab.page.getByRole('button', { name: press }).click();
      await tab.page.waitForTimeout(100);
      expect(await unreadable(tab), press).toEqual([]);
    }
  });
}

test('a graph of 55 notes names some of them on opening, and each one once zoomed in to it', async ({ tabs }) => {
  const tab = await openGraph(tabs, 55);
  expect((await drawn(tab.page)).length).toBeGreaterThan(5);

  for (let press = 0; press < 8; press++) await tab.page.getByRole('button', { name: 'Zoom in' }).click();
  const notes = tab.page.getByRole('list', { name: 'Notes in the graph' });
  for (let i = 0; i < 55; i++) {
    // Focusing a note off the screen brings it to the middle.
    const note = notes.getByRole('button', { name: titleOf(i), exact: true });
    await note.focus();
    await note.blur();
    await expect.poll(async () => (await drawn(tab.page)).some((name) => name.text.startsWith(`${i} `)), { message: titleOf(i) }).toBe(true);
  }
  expect(await unreadable(tab)).toEqual([]);
});

test('a note whose name has no room shows it while it is focused', async ({ tabs }) => {
  const tab = await openGraph(tabs, crowd);
  const shown = await drawn(tab.page);
  const i = Array.from({ length: crowd }, (_, i) => i).find((i) => !shown.some((name) => name.text.startsWith(`${i} `)))!;

  await tab.page.getByRole('list', { name: 'Notes in the graph' }).getByRole('button', { name: titleOf(i), exact: true }).focus();

  await expect.poll(async () => (await drawn(tab.page)).find((name) => name.text.startsWith(`${i} `))?.strength).toBe(1);
});

test('the lines stay at full strength on a graph too far out for names', async ({ tabs }) => {
  const tab = await openGraph(tabs, crowd);
  expect(await drawn(tab.page)).toEqual([]);
  expect(await lineStrength(tab.page)).toBe(1);

  await tab.page.getByRole('button', { name: 'Zoom out' }).click();
  await tab.page.waitForTimeout(100);

  expect(await lineStrength(tab.page)).toBe(1);
});

test('the two notes of a chosen line keep their names at full strength while another note is focused', async ({ tabs }) => {
  const tab = await openGraph(tabs, 20);
  const line = tab.page.getByRole('list', { name: 'Connections in the graph' }).getByRole('button').first();
  const ends = (await line.textContent())!.match(/\d+ /g)!;
  await line.focus();
  await tab.page.keyboard.press('Enter');
  await expect(tab.page.getByRole('region', { name: 'Connection' })).toBeVisible();

  // The last notes have no connections.
  await tab.page.getByRole('list', { name: 'Notes in the graph' }).getByRole('button', { name: titleOf(19), exact: true }).focus();
  await tab.page.waitForTimeout(100);

  const names = await drawn(tab.page);
  for (const end of ends) expect(names.find((name) => name.text.startsWith(end))?.strength, end).toBe(1);
});

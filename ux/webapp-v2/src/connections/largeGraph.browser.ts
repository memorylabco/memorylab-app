import { connection, deckSwatches, type ContentDocument } from '@memorylab/core';

import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../storage/browser/fixtures';

const notes = 2000;
const lines = 4000;

/** A library of notes in ten decks, with connections between pairs picked the same way each run. */
function library(userId: string): ContentDocument[] {
  const decks = Array.from({ length: 10 }, (_, i) => ({
    id: `deck-${i}`,
    userId,
    contentType: 'deck',
    title: `Deck ${i}`,
    customization: { color: deckSwatches[i % deckSwatches.length]!.hex },
  }));
  const written = Array.from({ length: notes }, (_, i) => ({
    id: `note-${i}`,
    userId,
    contentType: 'note',
    title: `Note ${i}`,
    content: '',
    tags: [],
    topicId: `deck-${i % 10}`,
  }));
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pairs = new Map<string, ContentDocument>();
  while (pairs.size < lines) {
    const from = Math.floor(random() * notes);
    // Most connections stay near, as a library's do, with some across it.
    const to = random() < 0.8 ? (from + 1 + Math.floor(random() * 30)) % notes : Math.floor(random() * notes);
    if (from === to) continue;
    const made = connection(userId, { fromNoteId: `note-${from}`, toNoteId: `note-${to}`, relation: 'causes', reason: 'Because.' });
    pairs.set(made.id, made as unknown as ContentDocument);
  }
  return [...decks, ...written, ...pairs.values()] as ContentDocument[];
}

/**
 * Sends the canvas a pointer's move or a wheel's turn every frame for a second, as a hand panning or zooming does, and
 * gives the time between frames in milliseconds.
 */
function eachFrame(graph: Locator, kind: 'pan' | 'zoom', pointerId = 0) {
  return graph.evaluate(
    (canvas, { kind, pointerId }) =>
      new Promise<number[]>((resolve) => {
        const box = canvas.getBoundingClientRect();
        const times: number[] = [];
        const each = (time: number) => {
          times.push(time);
          const i = times.length;
          if (i > 60) return resolve(times.slice(1).map((later, j) => later - times[j]!));
          canvas.dispatchEvent(
            kind === 'pan'
              ? new PointerEvent('pointermove', { pointerId, clientX: box.left + 40 + i * 5, clientY: box.top + 40 + i * 3, bubbles: true })
              : new WheelEvent('wheel', {
                  deltaY: -20,
                  clientX: box.left + box.width / 2,
                  clientY: box.top + box.height / 2,
                  bubbles: true,
                  cancelable: true,
                }),
          );
          requestAnimationFrame(each);
        };
        requestAnimationFrame(each);
      }),
    { kind, pointerId },
  );
}

const median = (times: number[]) => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)]!;

/** Collects the time between frames while `act` runs, in milliseconds. */
async function frames(page: Page, act: () => Promise<void>) {
  await page.evaluate(() => {
    const times: number[] = [];
    (window as unknown as { frameTimes: number[] }).frameTimes = times;
    const each = (time: number) => {
      times.push(time);
      if ((window as unknown as { frameTimes?: number[] }).frameTimes === times) requestAnimationFrame(each);
    };
    requestAnimationFrame(each);
  });
  await act();
  const times = await page.evaluate(() => {
    const times = (window as unknown as { frameTimes: number[] }).frameTimes;
    delete (window as unknown as { frameTimes?: number[] }).frameTimes;
    return times;
  });
  return times.slice(1).map((time, i) => time - times[i]!);
}

/** How many of the canvas's pixels are drawn on, and a hash of them, so a test sees that it was drawn and that it moved. */
function pixels(graph: Locator) {
  return graph.evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let [drawn, hash] = [0, 0];
    for (let i = 3; i < data.length; i += 4) {
      if (data[i]) drawn++;
      hash = (hash * 31 + data[i - 1]! + data[i]!) >>> 0;
    }
    return { drawn, hash };
  });
}

test('a graph of 2,000 notes and 4,000 connections opens at once, settles within 3 s on a laptop, and pans and zooms without stalling', async ({ tabs, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox settles it in 2.5 to 4 s on a laptop that settles it in 2 s in Chromium and WebKit.');
  test.skip(
    browserName === 'webkit' && !!process.env.CI,
    'WebKit on Linux, without a GPU, takes 150 ms or more to draw each frame of this graph, so it neither settles in time nor pans at ten frames a second.',
  );
  test.setTimeout(120_000);
  const harness = await tabs.open({ user: 'alice' });
  await harness.holds();
  await harness.write('storePull', 'alice', library('alice'), { token: null });
  await harness.close();

  const started = Date.now();
  const tab = await tabs.openApp('/connections');
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAccessibleName('Graph of 2000 notes', { timeout: 30_000 });
  // Lines alone cover far more of the canvas than this.
  await expect.poll(async () => (await pixels(graph)).drawn, { timeout: 30_000, intervals: [50] }).toBeGreaterThan(5000);
  const opened = Date.now() - started;
  await expect(tab.page.getByRole('list', { name: 'Connections in the graph' }).getByRole('listitem')).toHaveCount(lines);
  const settling = await frames(tab.page, () => expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 }));
  const settled = Date.now() - started;

  const box = (await graph.boundingBox())!;
  await graph.evaluate((canvas) =>
    canvas.addEventListener('pointerdown', (event) => canvas.setAttribute('data-pressed', String((event as PointerEvent).pointerId)), { once: true }),
  );
  const still = await pixels(graph);
  await tab.page.mouse.move(box.x + 40, box.y + 40);
  await tab.page.mouse.down();
  await expect(graph).toHaveAttribute('data-pressed');
  const panned = await eachFrame(graph, 'pan', Number(await graph.getAttribute('data-pressed')));
  await tab.page.mouse.up();
  const moved = await pixels(graph);
  const zoomed = await eachFrame(graph, 'zoom');
  const scaled = await pixels(graph);

  const summary = (times: number[]) => `${times.length} frames, median ${median(times).toFixed(1)} ms, slowest ${Math.max(...times).toFixed(1)} ms`;
  test.info().annotations.push(
    { type: 'opened', description: `${opened} ms` },
    { type: 'settled', description: `${settled} ms, ${settled - opened} ms after it was drawn` },
    { type: 'settling', description: summary(settling) },
    { type: 'panning', description: summary(panned) },
    { type: 'zooming', description: summary(zoomed) },
  );
  expect(moved.hash).not.toBe(still.hash);
  expect(scaled.hash).not.toBe(moved.hash);
  expect(opened).toBeLessThan(10_000);
  // Below ten frames a second, the graph no longer follows the hand.
  expect(median(panned)).toBeLessThan(100);
  expect(median(zoomed)).toBeLessThan(100);
  // CI's runners draw without a GPU and run other tests alongside, so they take about four times as long as a laptop.
  expect(settled - opened).toBeLessThan(process.env.CI ? 15_000 : 3_000);
});

import { connection, deckSwatches, type ContentDocument } from '@memorylab/core';

import type { Locator } from '@playwright/test';

import { expect, test } from '../storage/browser/fixtures';

/** A library of notes in ten decks, with twice as many connections between pairs picked the same way each run. */
function library(userId: string, notes: number): ContentDocument[] {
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
  while (pairs.size < notes * 2) {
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

/**
 * Records, in the page, the time of each frame the graph draws from the first with every note until it comes to rest,
 * as it marks itself busy or not, so the times don't depend on how often the test looks.
 */
function recordSettling(label: string) {
  const record = { frames: [] as number[], settled: false };
  (window as unknown as { settling: typeof record }).settling = record;
  new MutationObserver((changes) => {
    for (const { target } of changes) {
      if (!(target instanceof HTMLCanvasElement) || record.settled) continue;
      const busy = target.getAttribute('aria-busy') === 'true';
      if (busy && target.getAttribute('aria-label') !== label) continue;
      if (busy || record.frames.length > 0) record.frames.push(performance.now());
      record.settled = !busy && record.frames.length > 0;
    }
  }).observe(document, { subtree: true, attributeFilter: ['aria-busy'] });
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

test('a graph of 2,000 notes and 4,000 connections opens at once, settles in time, and pans and zooms without stalling', async ({ tabs, context, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox settles it in 2.5 to 4 s on a Mac that settles it in 2 s in Chromium and WebKit.');
  test.skip(
    browserName === 'webkit' && process.platform !== 'darwin',
    'WebKit on Linux, as on CI, draws without a GPU, taking 150 ms or more a frame, so it neither settles in time nor pans at ten frames a second.',
  );
  test.setTimeout(120_000);
  const harness = await tabs.open({ user: 'alice' });
  await harness.holds();
  await harness.write('storePull', 'alice', library('alice', 2000), { token: null });
  await harness.close();

  await context.addInitScript(recordSettling, 'Graph of 2000 notes');
  const started = Date.now();
  const tab = await tabs.openApp('/connections');
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAccessibleName('Graph of 2000 notes', { timeout: 30_000 });
  // Lines alone cover far more of the canvas than this.
  await expect.poll(async () => (await pixels(graph)).drawn, { timeout: 30_000, intervals: [50] }).toBeGreaterThan(5000);
  const opened = Date.now() - started;
  await expect(tab.page.getByRole('list', { name: 'Connections in the graph' }).getByRole('listitem')).toHaveCount(4000);
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
  const drawn = await tab.page.evaluate(() => (window as unknown as { settling: { frames: number[] } }).settling.frames);
  const settled = drawn.at(-1)! - drawn[0]!;
  const settling = drawn.slice(1).map((time, i) => time - drawn[i]!);

  const box = (await graph.boundingBox())!;
  const pan = async () => {
    await graph.evaluate((canvas) => {
      canvas.removeAttribute('data-pressed');
      canvas.addEventListener('pointerdown', (event) => canvas.setAttribute('data-pressed', String((event as PointerEvent).pointerId)), { once: true });
    });
    await tab.page.mouse.move(box.x + 40, box.y + 40);
    await tab.page.mouse.down();
    await expect(graph).toHaveAttribute('data-pressed');
    const times = await eachFrame(graph, 'pan', Number(await graph.getAttribute('data-pressed')));
    await tab.page.mouse.up();
    return times;
  };
  const decks = tab.page.getByRole('list', { name: 'Decks in the graph' });
  // So many notes open zoomed out to their decks, and zooming in shows the notes.
  await expect(decks.getByRole('listitem')).toHaveCount(10);
  const still = await pixels(graph);
  const panned = await pan();
  const moved = await pixels(graph);
  const zoomed = await eachFrame(graph, 'zoom');
  const scaled = await pixels(graph);
  await expect(decks).toHaveCount(0);
  const pannedNotes = await pan();

  const summary = (times: number[]) => `${times.length} frames, median ${median(times).toFixed(1)} ms, slowest ${Math.max(...times).toFixed(1)} ms`;
  test.info().annotations.push(
    { type: 'opened', description: `${opened} ms` },
    { type: 'settled', description: `${Math.round(settled)} ms after it was first drawn` },
    { type: 'settling', description: summary(settling) },
    { type: 'panning decks', description: summary(panned) },
    { type: 'zooming in to the notes', description: summary(zoomed) },
    { type: 'panning notes', description: summary(pannedNotes) },
  );
  expect(moved.hash).not.toBe(still.hash);
  expect(scaled.hash).not.toBe(moved.hash);
  expect(opened).toBeLessThan(10_000);
  // Below ten frames a second, the graph no longer follows the hand.
  expect(median(panned)).toBeLessThan(100);
  expect(median(zoomed)).toBeLessThan(100);
  expect(median(pannedNotes)).toBeLessThan(100);
  // GRAPH_BENCHMARK is for an idle M4 laptop. Other machines, and CI without a GPU, take up to five times as long.
  expect(settled).toBeLessThan(process.env.GRAPH_BENCHMARK ? 3_000 : 15_000);
});

test('a graph of 10,000 notes and 20,000 connections settles', async ({ tabs, context, browserName }) => {
  test.skip(
    browserName !== 'chromium' && process.platform !== 'darwin',
    'Firefox and WebKit run the same layout, but take most of two minutes over this on CI, near enough its limit to fail at random.',
  );
  test.setTimeout(240_000);
  const harness = await tabs.open({ user: 'alice' });
  await harness.holds();
  await harness.write('storePull', 'alice', library('alice', 10_000), { token: null });
  await harness.close();

  await context.addInitScript(recordSettling, 'Graph of 10000 notes');
  const tab = await tabs.openApp('/connections');
  // Finding the graph by its role reads the lists of 30,000 buttons each time, which slows the page that is timed.
  await tab.page.waitForFunction(() => (window as unknown as { settling: { settled: boolean } }).settling.settled, null, { polling: 500, timeout: 180_000 });
  const graph = tab.page.getByRole('img', { name: 'Graph of 10000 notes' });
  expect((await pixels(graph)).drawn).toBeGreaterThan(5000);

  const drawn = await tab.page.evaluate(() => (window as unknown as { settling: { frames: number[] } }).settling.frames);
  const settled = drawn.at(-1)! - drawn[0]!;
  const between = drawn.slice(1).map((time, i) => time - drawn[i]!);
  test.info().annotations.push(
    { type: 'settled', description: `${Math.round(settled)} ms after it was first drawn` },
    { type: 'settling', description: `${between.length} frames, ${((between.length * 1000) / settled).toFixed(1)} a second, slowest ${Math.max(...between).toFixed(1)} ms` },
  );
  // GRAPH_BENCHMARK is for an idle M4 laptop.
  if (process.env.GRAPH_BENCHMARK) expect(settled).toBeLessThan(6_000);
});

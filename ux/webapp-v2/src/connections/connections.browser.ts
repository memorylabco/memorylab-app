import type { Locator } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from '../storage/browser/fixtures';

/** Whether anything is drawn on the canvas at a point of the page. */
function drawnAt(graph: Locator, x: number, y: number) {
  return graph.evaluate(
    (canvas: HTMLCanvasElement, { x, y }) => {
      const box = canvas.getBoundingClientRect();
      const ratio = canvas.width / box.width;
      const [, , , alpha] = canvas.getContext('2d')!.getImageData(Math.round((x - box.left) * ratio), Math.round((y - box.top) * ratio), 1, 1).data;
      return alpha! > 0;
    },
    { x, y },
  );
}

test('clicking a note on the graph opens it', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAccessibleName('Graph of 1 note');
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });

  const box = (await graph.boundingBox())!;
  await tab.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  await expect.poll(() => tab.path()).toBe('/notes/n1');
});

test('clicking a line shows its type and reason', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  await tab.write('createNote', 'alice', 'n2', { title: 'Cellular respiration', content: '', tags: [], topicId: null });
  await tab.write('saveConnection', 'alice', { fromNoteId: 'n1', toNoteId: 'n2', relation: 'partOf', reason: 'It is the second stage.' });
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAccessibleName('Graph of 2 notes');
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  const box = (await graph.boundingBox())!;

  // The graph is fitted to its middle, where the line between its two notes crosses.
  await tab.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  const details = tab.page.getByRole('region', { name: 'Connection' });
  await expect(details).toContainText('Krebs cycle → Cellular respiration');
  await expect(details).toContainText('Part of');
  await expect(details).toContainText('It is the second stage.');
  expect(await tab.path()).toBe('/connections');
});

test('dragging the graph moves it without opening a note', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAccessibleName('Graph of 1 note');
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  const box = (await graph.boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  await tab.page.mouse.move(centre.x + 120, centre.y + 80);
  await tab.page.mouse.down();
  await tab.page.mouse.move(centre.x + 20, centre.y + 30, { steps: 5 });
  await tab.page.mouse.up();
  await tab.page.mouse.click(centre.x, centre.y);
  await expect.poll(() => tab.path()).toBe('/connections');

  await tab.page.mouse.click(centre.x - 100, centre.y - 50);
  await expect.poll(() => tab.path()).toBe('/notes/n1');
});

test('a press on a note that the browser cancels opens nothing', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  const pressed = graph.evaluate(
    (canvas) => new Promise<number>((resolve) => canvas.addEventListener('pointerdown', (event) => resolve((event as PointerEvent).pointerId), { once: true })),
  );
  const box = (await graph.boundingBox())!;

  await tab.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await tab.page.mouse.down();
  await graph.dispatchEvent('pointercancel', { pointerId: await pressed, bubbles: true });
  await tab.page.mouse.up();

  await tab.page.waitForTimeout(500);
  expect(await tab.path()).toBe('/connections');
});

test('a second pointer pressed during a press on a note leaves that press to open it', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  const pressed = graph.evaluate(
    (canvas) => new Promise<number>((resolve) => canvas.addEventListener('pointerdown', (event) => resolve((event as PointerEvent).pointerId), { once: true })),
  );
  const box = (await graph.boundingBox())!;

  await tab.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await tab.page.mouse.down();
  const other = (await pressed) + 1;
  await graph.dispatchEvent('pointerdown', { pointerId: other, button: 0, clientX: box.x + 40, clientY: box.y + 40, bubbles: true });
  await graph.dispatchEvent('pointerup', { pointerId: other, button: 0, clientX: box.x + 40, clientY: box.y + 40, bubbles: true });
  await tab.page.mouse.up();

  await expect.poll(() => tab.path()).toBe('/notes/n1');
});

test('a dragged note keeps following the pointer while a note is added', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  const box = (await graph.boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  await tab.page.mouse.move(centre.x, centre.y);
  await tab.page.mouse.down();
  await tab.page.mouse.move(centre.x + 60, centre.y, { steps: 4 });
  await tab.write('createNote', 'alice', 'n2', { title: 'Golgi apparatus', content: '', tags: [], topicId: null });
  await expect(graph).toHaveAccessibleName('Graph of 2 notes');
  await tab.page.mouse.move(centre.x, centre.y + 20, { steps: 4 });

  await expect.poll(() => drawnAt(graph, centre.x, centre.y + 20)).toBe(true);
  await expect.poll(() => drawnAt(graph, centre.x + 60, centre.y)).toBe(false);
});

test('a press on a note deleted meanwhile opens nothing', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  const box = (await graph.boundingBox())!;

  await tab.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await tab.page.mouse.down();
  await tab.write('deleteDocument', 'alice', 'n1');
  await expect(graph).toHaveAccessibleName('Graph of 0 notes');
  await tab.page.mouse.up();

  await tab.page.waitForTimeout(500);
  expect(await tab.path()).toBe('/connections');
});

test('the graph settles in seconds when the browser draws only ten frames a second', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.page.evaluate(() => {
    window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 100);
    window.cancelAnimationFrame = (handle) => window.clearTimeout(handle);
  });
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAccessibleName('Graph of 1 note');

  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 12_000 });
});

test('the graph goes on settling while the page is too busy to draw it', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAccessibleName('Graph of 0 notes');
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  await tab.page.evaluate(() => {
    const next = window.requestAnimationFrame.bind(window);
    const waiting: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (callback) => waiting.push(callback);
    Object.assign(window, {
      drawAgain() {
        window.requestAnimationFrame = next;
        for (const callback of waiting) next(callback);
      },
    });
  });
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  await expect(graph).toHaveAccessibleName('Graph of 1 note');
  await tab.page.waitForTimeout(5000);

  const frames = await graph.evaluate(
    (canvas) =>
      new Promise<number>((resolve) => {
        let frames = 0;
        new MutationObserver(() => {
          frames++;
          if (canvas.getAttribute('aria-busy') === 'false') resolve(frames);
        }).observe(canvas, { attributeFilter: ['aria-busy'] });
        (window as unknown as { drawAgain(): void }).drawAgain();
      }),
  );

  expect(frames).toBeLessThan(5);
});

test('the graph settles, and its notes open, when the browser cannot load the script that lays it out', async ({ tabs, context }) => {
  await context.addInitScript(() => {
    const { Worker } = window;
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(options?.name === 'storage' ? url : '/assets/missing.js', options);
      }
    };
  });
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  const graph = tab.page.getByRole('img', { name: /^Graph of/ });
  await expect(graph).toHaveAccessibleName('Graph of 1 note');
  await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  const box = (await graph.boundingBox())!;

  await tab.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  await expect.poll(() => tab.path()).toBe('/notes/n1');
});

test.describe('writing a note not written yet while a note that links to it is open in another tab', () => {
  const mitochondria = { title: 'Mitochondria', content: 'See [[Krebs cycle]].', tags: [], topicId: null };

  async function openBoth(tabs: Tabs) {
    const graph = await tabs.openApp('/connections');
    await graph.holds();
    await graph.write('createNote', 'alice', 'n1', mitochondria);
    const note = await tabs.openApp('/notes/n1', { hidden: true });
    await expect(note.editor).toHaveText('See [[Krebs cycle]].');
    return { graph, note };
  }

  async function writeIt(graph: AppTab) {
    await graph.page.getByRole('list', { name: 'Notes in the graph' }).getByRole('button', { name: 'Krebs cycle (not written yet)' }).focus();
    await graph.page.keyboard.press('Enter');
    await graph.page.getByRole('alertdialog', { name: 'Write Krebs cycle?' }).getByRole('button', { name: 'Write it' }).click();
    await expect.poll(() => graph.path()).not.toBe('/connections');
    return (await graph.path()).slice('/notes/'.length);
  }

  async function typeAtEnd(tab: AppTab, text: string) {
    await tab.editor.click();
    await tab.page.keyboard.press('End');
    await tab.page.keyboard.type(text);
  }

  const stored = async (tab: AppTab) => (await tab.read('getDocument', 'alice', 'n1'))?.content;

  test('the open note shows the new link', async ({ tabs }) => {
    const { graph, note } = await openBoth(tabs);

    const written = await writeIt(graph);

    await expect(note.editor.locator(`[data-note-id="${written}"]`)).toHaveText('Krebs cycle');
    await expect(note.editor).toHaveText('See [[Krebs cycle]].');
    await expect(note.page.getByRole('alert')).toHaveCount(0);
    expect(await stored(graph)).toBe(`See [[${written}|Krebs cycle]].`);
  });

  test('the open note keeps edits it had not saved yet, and saves them with the new link', async ({ tabs }) => {
    const { graph, note } = await openBoth(tabs);
    // The note's save waits in its worker until the link is rewritten.
    await note.test('freeze');
    await typeAtEnd(note, ' Then ATP.');

    const written = await writeIt(graph);
    await note.test('thaw');

    await expect.poll(() => stored(graph), { timeout: 10_000 }).toBe(`See [[${written}|Krebs cycle]]. Then ATP.`);
    await expect(note.editor.locator(`[data-note-id="${written}"]`)).toHaveText('Krebs cycle');
    await expect(note.editor).toHaveText('See [[Krebs cycle]]. Then ATP.');
    await expect(note.page.getByRole('alert')).toHaveCount(0);
    await expect(note.status).toHaveText('Saved');
  });

  test('the open note shows the new link with the edits it saved just before', async ({ tabs }) => {
    const { graph, note } = await openBoth(tabs);
    await typeAtEnd(note, ' Then ATP.');
    await expect(note.status).toHaveText('Saved');

    const written = await writeIt(graph);

    await expect(note.editor.locator(`[data-note-id="${written}"]`)).toHaveText('Krebs cycle');
    await expect(note.editor).toHaveText('See [[Krebs cycle]]. Then ATP.');
    await expect(note.page.getByRole('alert')).toHaveCount(0);
    expect(await stored(graph)).toBe(`See [[${written}|Krebs cycle]]. Then ATP.`);
  });
});

test.describe('zoomed out to its decks', () => {
  async function openZoomedOut(tabs: Tabs) {
    const tab = await tabs.openApp('/connections');
    await tab.holds();
    await tab.write('createDocument', { id: 'biology', userId: 'alice', contentType: 'topic', title: 'Biology' });
    await tab.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: 'Cell Biology', topicId: 'biology' });
    for (const [id, title, topicId] of [
      ['krebs', 'Krebs cycle', 'cells'],
      ['atp', 'ATP', 'cells'],
      ['life', 'What life is', 'biology'],
      ['ser', 'Ser vs estar', null],
    ] as const) {
      await tab.write('createNote', 'alice', id, { title, content: '', tags: [], topicId });
    }
    await tab.write('saveConnection', 'alice', { fromNoteId: 'krebs', toNoteId: 'life', relation: 'partOf', reason: 'It is how cells live.' });
    const graph = tab.page.getByRole('img', { name: 'Graph of 4 notes' });
    await expect(graph).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
    const decks = tab.page.getByRole('list', { name: 'Decks in the graph' });
    await expect(decks).toHaveCount(0);
    for (let press = 0; press < 8; press++) await tab.page.getByRole('button', { name: 'Zoom out' }).click();
    await expect(decks).toBeVisible();
    return { tab, graph, decks };
  }

  test('each deck is listed with its notes and links, and choosing one with the keyboard goes to its notes', async ({ tabs }) => {
    const { tab, decks } = await openZoomedOut(tabs);

    await expect(decks.getByRole('listitem')).toHaveText([
      'Cell Biology, 2 notes Linked to Biology',
      'Biology (topic), 1 note Linked to Cell Biology',
      'Not in a deck, 1 note No links',
    ]);
    await decks.getByRole('button', { name: 'Cell Biology, 2 notes' }).focus();
    await tab.page.keyboard.press('Enter');

    await expect(decks).toHaveCount(0);
    await expect(tab.page.getByRole('list', { name: 'Notes in the graph' }).getByRole('button', { name: /^(Krebs cycle|ATP)$/ }).and(tab.page.locator(':focus'))).toBeVisible();
    expect(await tab.path()).toBe('/connections');
  });

  test('zooming back in shows the notes, and takes the decks off the list', async ({ tabs }) => {
    const { tab, decks } = await openZoomedOut(tabs);

    for (let press = 0; press < 4; press++) await tab.page.getByRole('button', { name: 'Zoom in' }).click();

    await expect(decks).toHaveCount(0);
  });
});

test('the graph is as wide as the header over it at every window height', async ({ tabs }) => {
  const tab = await tabs.openApp('/connections');
  await tab.holds();
  await tab.write('createNote', 'alice', 'n1', { title: 'Krebs cycle', content: '', tags: [], topicId: null });
  await expect(tab.page.getByRole('img', { name: 'Graph of 1 note' })).toBeVisible();

  for (const [width, height] of [
    [1280, 800],
    [1280, 560],
    [1280, 1100],
    [800, 700],
  ] as const) {
    await tab.page.setViewportSize({ width, height });
    const graph = (await tab.page.locator('.connections-graph').boundingBox())!;
    const header = (await tab.page.locator('.connections-header').boundingBox())!;
    expect(Math.abs(graph.width - header.width), `in a window ${width} by ${height}`).toBeLessThan(1);
    const asTallAsChromes = Math.max(362, Math.min((header.width * 3) / 4, height - 218));
    expect(Math.abs(graph.height - asTallAsChromes), `its height in a window ${width} by ${height}`).toBeLessThan(2);
  }
});

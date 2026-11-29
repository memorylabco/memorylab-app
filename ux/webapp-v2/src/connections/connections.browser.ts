import { expect, test } from '../storage/browser/fixtures';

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
  // Near where the forces pull it, so it barely drifts once let go.
  await tab.page.mouse.move(centre.x, centre.y + 20, { steps: 4 });
  await tab.page.mouse.up();
  await tab.page.mouse.down();
  await tab.page.mouse.up();

  await expect.poll(() => tab.path()).toBe('/notes/n1');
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

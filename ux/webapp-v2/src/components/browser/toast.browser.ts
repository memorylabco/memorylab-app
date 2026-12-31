import type { BrowserContext, Locator } from '@playwright/test';

import { expect, test } from '../../storage/browser/fixtures';

type Tabs = Parameters<Parameters<typeof test>[2]>[0]['tabs'];

const longTitle = 'X'.repeat(180);

for (const width of [1280, 390]) {
  test(`a toast naming a long unbroken title keeps its Undo inside a ${width} px window`, async ({ tabs }) => {
    const seeder = await tabs.openApp('/');
    await seeder.holds();
    await seeder.write('createNote', 'alice', 'n1', { title: 'Mitochondria', content: 'The powerhouse of the cell.', tags: [], topicId: null });
    await seeder.write('createNote', 'alice', 'n2', { title: longTitle, content: 'A long title.', tags: [], topicId: null });
    await seeder.write('saveConnection', 'alice', { fromNoteId: 'n1', toNoteId: 'n2' });
    const { page } = await tabs.openApp('/notes/n1');
    await page.setViewportSize({ width, height: 800 });

    await page.getByRole('button', { name: `Remove connection to ${longTitle}` }).click();

    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    await expect
      .poll(async () => {
        const box = (await undo.boundingBox())!;
        return box.x >= 0 && box.x + box.width <= width;
      }, 'Undo is inside the window')
      .toBe(true);
  });
}

// A longer title makes the earlier message wider than the newest one.
const alpha = 'Alpha, the earlier of the two notes';
const beta = 'Beta';

/** Removes two connections one after the other. */
async function removeTwo({ context, tabs }: { context: BrowserContext; tabs: Tabs }, [first, second] = [alpha, beta]) {
  const seeder = await tabs.openApp('/');
  await seeder.holds();
  await seeder.write('createNote', 'alice', 'n1', { title: 'Mitochondria', content: 'One.', tags: [], topicId: null });
  await seeder.write('createNote', 'alice', 'n2', { title: first, content: 'Two.', tags: [], topicId: null });
  await seeder.write('createNote', 'alice', 'n3', { title: second, content: 'Three.', tags: [], topicId: null });
  for (const toNoteId of ['n2', 'n3']) await seeder.write('saveConnection', 'alice', { fromNoteId: 'n1', toNoteId });
  await context.addInitScript(() => {
    const start = window.setTimeout;
    // Messages stay up however slowly the test runs.
    window.setTimeout = ((run: () => void, ms = 0) => start(run, ms > 1000 ? ms * 60 : ms)) as typeof window.setTimeout;
  });
  const { page } = await tabs.openApp('/notes/n1');
  const message = (title: string) => page.getByRole('dialog', { name: `Removed the connection to ${title}`, exact: true });
  for (const title of [first, second]) {
    await page.getByRole('button', { name: `Remove connection to ${title}` }).click();
    await expect(message(title)).toBeAttached();
  }
  const connected = (title: string) => expect(page.getByRole('button', { name: `Remove connection to ${title}` }));
  return { page, newest: message(second), earlier: message(first), connected };
}

/** Whether a message's Undo can be seen, and pressed with nothing over it. */
const readable = (message: Locator) =>
  message.getByRole('button', { name: 'Undo' }).evaluate((undo) => {
    const { x, y, width, height } = undo.getBoundingClientRect();
    if (!undo.contains(document.elementFromPoint(x + width / 2, y + height / 2))) return false;
    for (let at: Element | null = undo; at; at = at.parentElement) if (getComputedStyle(at).opacity !== '1') return false;
    return true;
  });

const undoSpot = async (message: Locator) => {
  const box = (await message.getByRole('button', { name: 'Undo' }).boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
};

test('a press where the newest of two messages has its Undo undoes what that message names', async ({ context, tabs }) => {
  const { page, newest, connected } = await removeTwo({ context, tabs });

  await page.mouse.click(...(await undoSpot(newest)));

  await connected(beta).toBeVisible();
  await connected(alpha).toHaveCount(0);
});

test('only the newest of two messages shows until it is pointed at, and then both do, each with its Undo', async ({ context, tabs }) => {
  const { newest, earlier, connected } = await removeTwo({ context, tabs });
  await expect.poll(() => readable(newest)).toBe(true);
  await expect(earlier).toHaveCSS('opacity', '0');

  await newest.hover();

  await expect.poll(() => readable(earlier)).toBe(true);
  expect(await readable(newest)).toBe(true);
  await earlier.getByRole('button', { name: 'Undo' }).click();
  await connected(alpha).toBeVisible();
  await connected(beta).toHaveCount(0);
});

test('a double press on Undo undoes only the newest message', async ({ context, tabs }) => {
  // As wide as each other, so the earlier message's Undo comes to where the newest one's was.
  const [first, second] = ['Note A', 'Note B'];
  const { page, newest, earlier, connected } = await removeTwo({ context, tabs }, [first, second]);
  await expect.poll(() => readable(newest)).toBe(true);
  const spot = await undoSpot(newest);

  await page.mouse.click(...spot);
  await expect.poll(() => readable(earlier)).toBe(true);
  await expect.poll(async () => Math.abs((await undoSpot(earlier))[1] - spot[1])).toBeLessThan(2);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });

  await connected(second).toBeVisible();
  await expect(newest).toHaveCount(0);
  await connected(first).toHaveCount(0);
  await expect(earlier).toBeVisible();
});

test('the keyboard reaches each message in turn, newest first, and shows the one it is on', async ({ context, tabs }) => {
  const { page, newest, earlier, connected } = await removeTwo({ context, tabs });

  await page.keyboard.press('F6');
  await page.keyboard.press('Tab');
  await expect(newest).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(newest.getByRole('button', { name: 'Undo' })).toBeFocused();
  await expect.poll(() => readable(newest)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(earlier).toBeFocused();
  await expect.poll(() => readable(earlier)).toBe(true);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await connected(beta).toBeVisible();
  await connected(alpha).toHaveCount(0);

  await expect(earlier).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await connected(alpha).toBeVisible();
});

test('a message naming a very long title stays inside a small window, with what happened and its Undo in sight', async ({ tabs }) => {
  const title = 'W'.repeat(1200);
  const seeder = await tabs.openApp('/');
  await seeder.holds();
  await seeder.write('createNote', 'alice', 'n1', { title, content: 'One.', tags: [], topicId: null });
  await seeder.write('createNote', 'alice', 'n2', { title: 'Mitochondria', content: 'Two.', tags: [], topicId: null });
  await seeder.write('saveConnection', 'alice', { fromNoteId: 'n1', toNoteId: 'n2' });

  const { page: other } = await tabs.openApp('/notes/n2');
  await other.setViewportSize({ width: 390, height: 600 });
  await other.getByRole('button', { name: /^Remove connection to W/ }).click();
  const removed = other.getByRole('dialog', { name: /^Removed the connection to W/ });
  await expect(removed).toBeInViewport({ ratio: 1 });
  await expect(removed.getByRole('button', { name: 'Undo' })).toBeInViewport({ ratio: 1 });

  const { page } = await tabs.openApp('/notes/n1');
  await page.setViewportSize({ width: 390, height: 600 });
  await page.getByRole('button', { name: 'Note options' }).click();
  await page.getByRole('menuitem', { name: 'Archive note' }).click();
  const archived = page.getByRole('dialog', { name: /^W+… archived\.$/ });
  await expect(archived).toBeInViewport({ ratio: 1 });
  await expect(archived.getByRole('button', { name: 'Undo' })).toBeInViewport({ ratio: 1 });
  const cutShort = await archived.getByRole('heading').evaluate((text) => text.scrollHeight > text.clientHeight + 1);
  expect(cutShort, 'archived. is out of sight').toBe(false);
});

import type { Locator } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from '../../storage/browser/fixtures';

const lines = (count: number) => Array.from({ length: count }, (_, at) => `Line ${at + 1}`);

type Kind = { path: string; seed: (tab: AppTab, count: number) => Promise<unknown>; text: (tab: AppTab) => Locator; what: string };

const kinds: Kind[] = [
  {
    what: 'note',
    path: '/notes/long',
    seed: (tab, count) => tab.write('createNote', 'alice', 'long', { title: 'Long', content: lines(count).join('\n\n'), tags: [], topicId: null }),
    text: (tab) => tab.editor,
  },
  {
    what: 'page',
    path: '/pages/long',
    seed: (tab, count) =>
      tab.write('createDocument', {
        id: 'long',
        userId: 'alice',
        contentType: 'page',
        title: 'Long',
        content: { type: 'doc', content: lines(count).map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) },
      }),
    text: (tab) => tab.page.getByRole('textbox', { name: 'Page', exact: true }),
  },
];

/** Two tabs on it, the second with an edit whose save waits until `stop`, which then finds the first tab's. */
async function openTwo(tabs: Tabs, { path, seed, text }: Kind, count: number, size = { width: 1280, height: 720 }) {
  const a = await tabs.openApp(path);
  await a.holds();
  await seed(a, count);
  await expect(text(a)).toContainText(`Line ${count}`);
  const b = await tabs.openApp(path, { hidden: true });
  await b.page.setViewportSize(size);
  await expect(text(b)).toContainText(`Line ${count}`);
  const stop = async () => {
    await b.test('freeze');
    await b.page.keyboard.type(' mine');
    await text(a).getByText('Line 1', { exact: true }).click();
    await a.page.keyboard.type(' theirs');
    await expect(a.page.getByRole('status').filter({ hasText: /^Saved/ })).toBeVisible();
    await b.test('thaw');
  };
  return { b, stop };
}

/** The top of the line, watched as each frame is drawn, so a move that is then put right counts too. */
async function watch(line: Locator) {
  await line.evaluate((element) => {
    const seen = ((window as unknown as { tops: number[] }).tops = [] as number[]);
    const note = () => {
      seen.push(Math.round(element.getBoundingClientRect().top));
      requestAnimationFrame(note);
    };
    note();
  });
  return () => line.page().evaluate(() => [...new Set((window as unknown as { tops: number[] }).tops)]);
}

for (const kind of kinds) {
  test(`a long ${kind.what} that stops saving says so, with both ways on, at the line being typed, which stays put`, async ({ tabs }) => {
    const { b, stop } = await openTwo(tabs, kind, 80);
    const last = kind.text(b).getByText(/^Line 80/);
    await last.click();
    const tops = await watch(last);

    await stop();

    const notice = b.page.getByRole('alert').filter({ hasText: 'was changed somewhere else' });
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(b.page.getByRole('button', { name: 'Keep my version' })).toBeInViewport({ ratio: 1 });
    await expect(b.page.getByRole('button', { name: 'Use the other version' })).toBeInViewport({ ratio: 1 });
    await expect(b.page.getByText('Not saved', { exact: true })).toBeInViewport({ ratio: 1 });
    expect(await tops()).toHaveLength(1);

    await b.page.getByRole('button', { name: 'Keep my version' }).click();
    await expect(notice).toHaveCount(0);
    await expect(b.page.getByText(/^Saved/)).toBeInViewport({ ratio: 1 });
    await expect(last).toBeInViewport({ ratio: 1 });
  });

  test(`a short ${kind.what} in a tall window that stops saving keeps the line being typed where it was`, async ({ tabs }) => {
    const { b, stop } = await openTwo(tabs, kind, 6, { width: 1280, height: 1400 });
    const last = kind.text(b).getByText(/^Line 6/);
    await last.click();
    const tops = await watch(last);

    await stop();

    await expect(b.page.getByRole('button', { name: 'Keep my version' })).toBeInViewport({ ratio: 1 });
    expect(await tops()).toHaveLength(1);
  });

  test(`the line being typed in a ${kind.what} is never under what says it isn’t saved`.replace('’', "'"), async ({ tabs }) => {
    const { b, stop } = await openTwo(tabs, kind, 80);
    const text = kind.text(b);
    await text.getByText('Line 40', { exact: true }).click();
    await text.getByText('Line 40', { exact: true }).evaluate((line) => window.scrollBy(0, line.getBoundingClientRect().top - 60));
    await stop();
    const keep = b.page.getByRole('button', { name: 'Keep my version' });
    await expect(keep).toBeInViewport();
    const below = async (line: Locator) => {
      const tools = (await b.page.getByRole('toolbar', { name: 'Formatting' }).boundingBox())!;
      return (await line.boundingBox())!.y - tools.y - tools.height;
    };
    await expect.poll(() => below(text.getByText(/^Line 40/))).toBeGreaterThan(0);

    for (let up = 0; up < 20; up++) await b.page.keyboard.press('ArrowUp');

    await expect.poll(() => below(text.getByText(/^Line 20/))).toBeGreaterThan(0);
    await expect(text.getByText(/^Line 20/)).toBeInViewport({ ratio: 1 });
  });
}

for (const kind of kinds) {
  test(`the title being typed in a ${kind.what} stays put when it stops saving`, async ({ tabs }) => {
    const { b, stop } = await openTwo(tabs, kind, 80);
    const title = b.page.getByRole('textbox', { name: kind.what === 'note' ? 'Title' : 'Page title', exact: true });
    await title.click();
    await b.page.evaluate(() => window.scrollTo(0, 60));
    const tops = await watch(title);

    await stop();

    await expect(b.page.getByRole('button', { name: 'Keep my version' })).toBeInViewport({ ratio: 1 });
    await b.page.waitForTimeout(200);
    if (kind.what === 'page') expect(await tops()).toHaveLength(1);
    // A note's is under the tools, so it moves as far as it must.
    const held = (await b.page.locator('.note-held').boundingBox())!;
    const box = (await title.boundingBox())!;
    expect(box.y >= held.y + held.height || box.y + box.height <= held.y).toBe(true);
  });
}

for (const beside of [false, true]) {
  test(`what says a note isn't saved is in view down to its details below it${beside ? ', beside Study AI' : ''}, and clear of the last line`, async ({ tabs }) => {
    const { b, stop } = await openTwo(tabs, kinds[0]!, 80, { width: beside ? 1024 : 860, height: 720 });
    if (beside) await b.page.getByRole('button', { name: 'Open Study AI' }).click();
    const last = b.editor.getByText(/^Line 80/);
    await last.click();

    await stop();

    const keep = b.page.getByRole('button', { name: 'Keep my version' });
    await expect(keep).toBeInViewport({ ratio: 1 });
    const tools = b.page.getByRole('toolbar', { name: 'Formatting' });
    const below = async () => (await last.boundingBox())!.y - (await tools.boundingBox())!.y - (await tools.boundingBox())!.height;
    await expect.poll(below).toBeGreaterThan(0);

    const addCloze = b.page.getByRole('button', { name: 'Add cloze' });
    await addCloze.scrollIntoViewIfNeeded();
    await b.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(addCloze).toBeInViewport({ ratio: 1 });
    await expect(keep).toBeInViewport({ ratio: 1 });
    await addCloze.click();
    await expect(b.page.getByRole('textbox', { name: 'Cloze text' })).toBeFocused();
    // The note's own padding is all that is left under its details.
    const under = () =>
      b.page.evaluate(() => document.documentElement.scrollHeight - window.scrollY - document.querySelector('.note-details')!.getBoundingClientRect().bottom);
    expect(await under()).toBeLessThan(120);
  });
}

test('a long note being edited from a revision session says so too when it stops saving', async ({ tabs }) => {
  const [note] = kinds;
  const a = await tabs.openApp('/notes/long');
  await a.holds();
  await note!.seed(a, 80);
  await expect(a.editor).toContainText('Line 80');
  const b = await tabs.openApp('/revision/session?notes=long', { hidden: true });
  await b.page.setViewportSize({ width: 1280, height: 720 });
  await b.page.getByRole('button', { name: 'Edit note' }).click({ timeout: 15_000 });
  const last = b.editor.getByText(/^Line 80/);
  // Firefox can leave the caret at the note's start when the text is clicked as the panel opens.
  await expect(async () => {
    await last.click();
    expect(await last.evaluate((line) => line.contains(getSelection()!.anchorNode))).toBe(true);
  }).toPass();
  const tops = await watch(last);
  await b.test('freeze');
  await b.page.keyboard.type(' mine');
  await a.editor.getByText('Line 1', { exact: true }).click();
  await a.page.keyboard.type(' theirs');
  await expect(a.status).toHaveText('Saved');

  await b.test('thaw');

  await expect(b.page.getByRole('button', { name: 'Keep my version' })).toBeInViewport({ ratio: 1 });
  await expect(b.page.getByText('Not saved', { exact: true })).toBeInViewport({ ratio: 1 });
  expect(await tops()).toHaveLength(1);
});

test('Keep my version stays where it first shows as the note opens, so a press on it lands', async ({ context, tabs }) => {
  const [note] = kinds;
  const { b, stop } = await openTwo(tabs, note!, 6);
  await b.editor.getByText('Line 6').click();
  await stop();
  await expect(b.page.getByRole('button', { name: 'Keep my version' })).toBeVisible();
  await b.close();
  await context.addInitScript(() => {
    const seen = ((window as unknown as { tops: number[] }).tops = [] as number[]);
    const look = () => {
      const button = [...document.querySelectorAll('button')].find((each) => each.textContent === 'Keep my version');
      if (button) seen.push(Math.round(button.getBoundingClientRect().top));
      requestAnimationFrame(look);
    };
    look();
  });

  const again = await tabs.openApp('/notes/long', { hidden: true });
  await expect(again.page.getByRole('button', { name: 'Keep my version' })).toBeVisible();
  await expect(again.page.getByRole('button', { name: 'Note options' })).toBeVisible();
  await again.page.waitForTimeout(300);

  const tops = await again.page.evaluate(() => (window as unknown as { tops: number[] }).tops);
  // The fonts can load after it shows, and move it by a few pixels.
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(10);
});

test('the tools stay where they are as the note saves and stops saving', async ({ tabs }) => {
  const { b, stop } = await openTwo(tabs, kinds[0]!, 80);
  await b.editor.getByText('Line 80').click();
  const options = b.page.getByRole('button', { name: 'Note options' });
  await expect(options).toBeVisible();
  const row = async () => {
    const [tools, menu] = [await b.page.getByRole('toolbar', { name: 'Formatting' }).boundingBox(), await options.boundingBox()];
    const held = await b.page.locator('.note-held').boundingBox();
    return { from: menu!.x - tools!.x, down: menu!.y - tools!.y, height: held!.height };
  };
  const saved = await row();

  await b.page.context().setOffline(true);
  await expect(b.status).toHaveText('Saved on this device');
  expect(await row()).toEqual(saved);
  await b.page.context().setOffline(false);
  await expect(b.status).toHaveText('Saved');
  await b.test('freeze');
  await b.page.keyboard.type('!');
  await expect(b.status).toHaveText('Saving…');
  expect(await row()).toEqual(saved);
  await b.test('thaw');
  await expect(b.status).toHaveText('Saved');
  await stop();
  await expect(b.status).toHaveText('Not saved');
  const { from, down } = await row();
  expect({ from, down }).toEqual({ from: saved.from, down: saved.down });
});

const clearOfTools = async (tab: AppTab, control: Locator) => {
  await expect(control).toBeFocused();
  const [held, box] = [(await tab.page.locator('.note-held').boundingBox())!, (await control.boundingBox())!];
  expect(box.y).toBeGreaterThanOrEqual(held.y + held.height);
  await expect(control).toBeInViewport();
};

test('Shift+Tab from the text shows the title it goes to, clear of the tools held at the top', async ({ tabs }) => {
  const tab = await tabs.openApp('/notes/long');
  await tab.holds();
  await kinds[0]!.seed(tab, 80);
  await tab.page.setViewportSize({ width: 1257, height: 720 });
  await tab.editor.getByText('Line 1', { exact: true }).click();
  await expect.poll(() => tab.page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe('Line 1');
  await tab.page.evaluate(() => window.scrollTo(0, 180));

  await tab.page.keyboard.press('Shift+Tab');

  await clearOfTools(tab, tab.title);
});

for (const stopped of [false, true]) {
  test(`Shift+Tab up a note's details shows each control clear of the tools${stopped ? ' and of what says it is not saved' : ''}`, async ({ tabs }) => {
    const { b, stop } = await openTwo(tabs, kinds[0]!, 80, { width: 860, height: stopped ? 600 : 400 });
    await b.editor.getByText('Line 80').click();
    if (stopped) {
      await stop();
      await expect(b.page.getByRole('button', { name: 'Keep my version' })).toBeVisible();
    }
    await b.page.getByRole('button', { name: 'Add cloze' }).focus();
    await b.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

    for (const name of ['Add flashcard', 'Connect a note', 'Add tag', /^Deck: /]) {
      await b.page.keyboard.press('Shift+Tab');
      await clearOfTools(b, b.page.getByRole('button', { name }));
    }
  });
}

test('Shift+Tab back into the text shows the line with the caret, clear of the tools held at the top', async ({ tabs }) => {
  const tab = await tabs.openApp('/notes/long');
  await tab.holds();
  await kinds[0]!.seed(tab, 80);
  await tab.page.setViewportSize({ width: 860, height: 600 });
  const last = tab.editor.getByText('Line 80');
  await last.click();
  await expect.poll(() => tab.page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe('Line 80');
  await tab.page.keyboard.press('Tab');
  await expect(tab.page.getByRole('button', { name: /^Deck: / })).toBeFocused();
  await tab.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

  await tab.page.keyboard.press('Shift+Tab');

  await expect(tab.editor).toBeFocused();
  const held = (await tab.page.locator('.note-held').boundingBox())!;
  await expect.poll(async () => (await last.boundingBox())!.y).toBeGreaterThanOrEqual(held.y + held.height);
  await expect(last).toBeInViewport({ ratio: 1 });
});

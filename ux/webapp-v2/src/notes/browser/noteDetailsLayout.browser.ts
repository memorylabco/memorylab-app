import type { Locator } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const longTag = 'A long tag with spaces in it for the exam on cellular respiration';
const longTitle = 'Mitochondria make ATP by chemiosmosis across their inner membrane';

const reason = 'Both describe how the cell turns the energy in food into ATP, step by step, in the same organelle.';

async function seedConnected(tabs: Tabs) {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Mitochondria', content: 'The powerhouse of the cell.', tags: ['organelles', longTag], topicId: null });
  for (let i = 1; i <= 6; i++) {
    await seed.write('createNote', 'alice', `c${i}`, { title: `Connected note ${i}`, content: 'Related.', tags: [], topicId: null });
    await seed.write('saveConnection', 'alice', { fromNoteId: 'n1', toNoteId: `c${i}`, relation: 'partOf', reason, madeBy: 'ai', state: 'applied' });
  }
  await seed.close();
}

/** The chip's box, and the box of its text, the remove button's left out. */
function boxes(chip: Locator) {
  return chip.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (node.textContent?.trim() && !node.parentElement?.closest('button') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    const texts: Node[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    const range = document.createRange();
    range.setStartBefore(texts[0]!);
    range.setEndAfter(texts.at(-1)!);
    const text = range.getBoundingClientRect();
    const chip = element.getBoundingClientRect();
    return {
      above: text.top - chip.top,
      below: chip.bottom - text.bottom,
      before: text.left - chip.left,
      after: chip.right - text.right,
      lines: new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size,
    };
  });
}

test('a note in a wide window stays in view while its details are scrolled to write a card', async ({ tabs }) => {
  await seedConnected(tabs);
  const tab = await tabs.openApp('/notes/n1');
  await tab.page.setViewportSize({ width: 1280, height: 800 });
  await expect(tab.editor).toHaveText('The powerhouse of the cell.');

  const details = tab.page.getByRole('complementary', { name: 'Note details' });
  await expect(details.getByRole('heading', { name: 'Connections · 6' })).toBeVisible();
  const box = (await details.boundingBox())!;
  await tab.page.mouse.move(box.x + box.width / 2, 400);
  for (let i = 0; i < 4; i++) await tab.page.mouse.wheel(0, 3000);

  const addCloze = tab.page.getByRole('button', { name: 'Add cloze' });
  await expect(addCloze).toBeInViewport({ ratio: 1 });
  await expect(tab.page.locator('.note-title')).toBeInViewport();
  await addCloze.click();

  const field = tab.page.getByRole('textbox', { name: 'Cloze text' });
  await expect(field).toBeInViewport();
  await expect(tab.page.locator('.note-title')).toBeInViewport();
  await expect(tab.editor).toBeInViewport();
});

test('a note in a narrow window has its details below it', async ({ tabs }) => {
  await seedConnected(tabs);
  const tab = await tabs.openApp('/notes/n1');
  await tab.page.setViewportSize({ width: 800, height: 800 });
  await expect(tab.editor).toHaveText('The powerhouse of the cell.');

  const sheet = (await tab.page.locator('article.note-sheet').boundingBox())!;
  const details = tab.page.getByRole('complementary', { name: 'Note details' });
  await expect(details.getByRole('heading', { name: 'Connections · 6' })).toBeVisible();
  expect((await details.boundingBox())!.y).toBeGreaterThanOrEqual(sheet.y + sheet.height);
  // All of them laid out on the page, none hidden inside a box of their own.
  expect(await details.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
});

test('a long tag grows its chip, with the space above and below a one-line tag has', async ({ tabs }) => {
  await seedConnected(tabs);
  const tab = await tabs.openApp('/notes/n1');
  await tab.page.setViewportSize({ width: 1280, height: 800 });
  const details = tab.page.getByRole('complementary', { name: 'Note details' });
  const chip = (text: string) => details.locator('.note-tag', { hasText: text });
  await expect(chip(longTag)).toBeVisible();

  const short = await boxes(chip('#organelles'));
  const long = await boxes(chip(longTag));

  expect(long.lines).toBeGreaterThan(1);
  expect(Math.abs(long.above - short.above)).toBeLessThanOrEqual(1);
  expect(Math.abs(long.below - short.below)).toBeLessThanOrEqual(1);
  expect(Math.abs(long.above - long.below)).toBeLessThanOrEqual(1);
});

test('a linked note with a long title grows its chip, with even space above and below', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'long', { title: longTitle, content: 'Chemiosmosis.', tags: [], topicId: null });
  await seed.close();
  const tab = await tabs.openApp('/notes/new');
  await tab.page.setViewportSize({ width: 1280, height: 800 });
  await tab.editor.click();
  await tab.page.keyboard.type('[[Mitochondria make');
  await tab.page.getByRole('option', { name: new RegExp(longTitle) }).click();

  const chip = tab.page.getByRole('complementary', { name: 'Note details' }).getByRole('link', { name: longTitle });
  await expect(chip).toBeVisible();
  const box = await boxes(chip);

  expect(box.lines).toBeGreaterThan(1);
  expect(box.above).toBeGreaterThan(0);
  expect(Math.abs(box.above - box.below)).toBeLessThanOrEqual(1);
});

test('a tag in the merge preview has even space on both sides', async ({ tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'older', { title: 'Spaced repetition', content: 'Reviews spread out over time.', tags: ['memory'], topicId: null });
  await seed.write('createNote', 'alice', 'newer', { title: 'Spacing effect', content: 'Spreading reviews out beats cramming.', tags: ['study'], topicId: null });
  await seed.write('saveConnection', 'alice', { fromNoteId: 'newer', toNoteId: 'older', relation: 'sameIdea', madeBy: 'ai', state: 'toMerge' });
  await seed.close();
  const tab = await tabs.openApp('/notes/newer');
  await tab.page.getByRole('group', { name: 'Merge with Spaced repetition?' }).getByRole('button', { name: 'Merge' }).click();

  const tag = tab.page.getByRole('dialog', { name: 'Merge into Spaced repetition?' }).locator('.note-tag', { hasText: '#memory' });
  await expect(tag).toBeVisible();
  const box = await boxes(tag);

  expect(Math.abs(box.before - box.after)).toBeLessThanOrEqual(1);
});

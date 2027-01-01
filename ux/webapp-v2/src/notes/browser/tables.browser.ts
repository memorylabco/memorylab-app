import { expect, test, type AppTab, type Tabs } from '../../storage/browser/fixtures';

const wars = 'Rome fought.\n\n| War | Years |\n|:--|--:|\n| First | 264 |\n\nCarthage lost.';

async function openNote(tabs: Tabs, content: string) {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createNote', 'alice', 'n1', { title: 'Punic Wars', content, tags: [], topicId: null });
  await seed.close();
  const tab = await tabs.openApp('/notes/n1');
  await tab.holds();
  const note = tab.page.getByRole('textbox', { name: 'Note' });
  return { tab, page: tab.page, note };
}

const saved = async (tab: AppTab) => (await tab.read('getDocument', 'alice', 'n1'))?.content;

test('a table is edited with the keyboard, and the note saves markdown', async ({ tabs }) => {
  const { tab, page, note } = await openNote(tabs, wars);
  await expect(note.getByRole('columnheader')).toHaveText(['War', 'Years']);

  await note.getByRole('cell', { name: 'First' }).click();
  await page.keyboard.press('Tab');
  await page.keyboard.type('264-241 BC');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Second');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('218');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Then ');

  await expect
    .poll(() => saved(tab))
    .toBe('Rome fought.\n\n| War | Years |\n| :--- | ---: |\n| First | 264-241 BC |\n| Second | 218 |\n\nThen Carthage lost.');
});

test('Tab, Enter and what is typed all go in the table before its tools are fetched', async ({ context, tabs }) => {
  await context.route('**/assets/tableTools-*.js', () => new Promise(() => {}));
  const { tab, page, note } = await openNote(tabs, wars);

  await note.getByRole('cell', { name: 'First' }).click();
  await page.keyboard.press('Tab');
  await page.keyboard.type('241');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Second');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.type('I');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.type('!');

  await expect.poll(() => saved(tab)).toBe('Rome fought.\n\n| War | Years |\n| :--- | ---: |\n| I | 241 |\n| Second! |  |\n\nCarthage lost.');
});

for (const [how, from, to] of [
  ['dragging down', 'one', 'four'],
  ['dragging up', 'four', 'one'],
  ['Shift and an arrow key', 'one', null],
] as const) {
  for (const key of ['Backspace', 'x', 'ControlOrMeta+V']) {
    test(`${key} after ${how} keeps every row and the other cells, before the table\'s tools are fetched`, async ({ context, tabs }) => {
      await context.route('**/assets/tableTools-*.js', () => new Promise(() => {}));
      const { page, note } = await openNote(tabs, 'Copied\n\n| A | B |\n| --- | --- |\n| one | two |\n| three | four |');
      await note.getByText('Copied').dblclick({ position: { x: 10, y: 10 } });
      await page.keyboard.press('ControlOrMeta+C');

      if (to) {
        await note.getByRole('cell', { name: from }).hover();
        await page.mouse.down();
        await note.getByRole('cell', { name: to }).hover();
        await page.mouse.up();
      } else {
        await note.getByRole('cell', { name: from }).click();
        for (let step = 0; step < 3; step += 1) await page.keyboard.press('Shift+ArrowDown');
      }
      await page.keyboard.press(key);

      await expect(note.getByRole('row')).toHaveCount(3);
      const others = ['one', 'two', 'three', 'four'].filter((text) => text !== from);
      for (const text of others) await expect(note.getByRole('cell', { name: text, exact: true })).toBeVisible();
      if (key.endsWith('+V')) await expect(note.getByText('Copied')).toHaveCount(2);
    });
  }
}

for (const key of ['Backspace', 'x']) {
  test(`${key} after dragging over cells as the table\'s tools arrive keeps every row and the other cells`, async ({ context, tabs }) => {
    let arrive = () => {};
    const held = new Promise<void>((resolve) => (arrive = resolve));
    await context.route('**/assets/tableTools-*.js', async (route) => {
      await held;
      await route.continue();
    });
    const { page, note } = await openNote(tabs, '| A | B |\n| --- | --- |\n| one | two |\n| three | four |');
    const to = (await note.getByRole('cell', { name: 'three' }).boundingBox())!;

    await note.getByRole('cell', { name: 'one' }).hover();
    await page.mouse.down();
    const arrived = page.waitForResponse('**/assets/tableTools-*.js');
    arrive();
    await (await arrived).finished();
    await page.waitForTimeout(150);
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.press(key);

    await expect(note.getByRole('row')).toHaveCount(3);
    for (const text of ['two', 'four']) await expect(note.getByRole('cell', { name: text, exact: true })).toBeVisible();
  });
}

test('Tab pressed as a cell is clicked stays in the table', async ({ tabs }) => {
  const { page, note } = await openNote(tabs, wars);
  await expect(note.getByRole('cell', { name: 'First' })).toBeVisible();

  // In one task, before the browser tells the editor where the caret went.
  const taken = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('.ProseMirror')!;
    body.focus();
    getSelection()!.collapse(body.querySelector('td p')!.firstChild, 1);
    return !body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', keyCode: 9, bubbles: true, cancelable: true }));
  });
  expect(taken).toBe(true);
  await page.keyboard.type('241');

  await expect(note.getByRole('cell', { name: '241' })).toBeVisible();
});

test('the Table menu changes the table and gives the note the caret back', async ({ tabs }) => {
  const { tab, page, note } = await openNote(tabs, wars);
  await expect(page.getByRole('button', { name: 'Table', exact: true })).toHaveCount(0);

  await note.getByRole('cell', { name: 'First' }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add column right' }).click();
  await expect(note.getByRole('columnheader')).toHaveCount(3);
  await expect(note).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.type('Sicily');

  await expect.poll(() => saved(tab)).toBe('Rome fought.\n\n| War |  | Years |\n| :--- | --- | ---: |\n| First | Sicily | 264 |\n\nCarthage lost.');
  await page.getByRole('button', { name: 'Table', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Delete table' }).press('Enter');
  await expect.poll(() => saved(tab)).toBe('Rome fought.\n\nCarthage lost.');
});

test('a table put in from the toolbar is ready to type in', async ({ tabs }) => {
  const { tab, page, note } = await openNote(tabs, 'Rome fought.');
  await note.getByText('Rome fought.').click();
  await page.getByRole('button', { name: 'Insert table' }).click();
  await expect(note.getByRole('columnheader')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Table', exact: true })).toBeVisible();
  await page.keyboard.type('War');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Years');

  await expect.poll(() => saved(tab)).toBe('Rome fought.\n\n| War | Years |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |');
});

test('the toolbar stays on one row with the rest of the note\'s tools at 1280 pixels wide, in a table and while saving', async ({ tabs }) => {
  const { page, note } = await openNote(tabs, wars);
  await page.setViewportSize({ width: 1280, height: 800 });
  await note.getByRole('cell', { name: 'First' }).click();
  await expect(page.getByRole('button', { name: 'Table', exact: true })).toBeVisible();
  await page.keyboard.type('!');
  await expect(page.getByText('Saving…')).toBeVisible();

  // Read in one go, before the note is saved.
  const [bar, options, status] = await page.evaluate(() =>
    ['.note-toolbar', '[aria-label="Note options"]', '.note-status'].map((selector) => {
      const { top, height } = document.querySelector(selector)!.getBoundingClientRect();
      return top + height / 2;
    }),
  );
  expect(Math.abs(bar! - options!)).toBeLessThan(2);
  expect(Math.abs(bar! - status!)).toBeLessThan(2);
});

test('undo gives a pasted table and an edited cell back as they were', async ({ tabs }) => {
  const { tab, page, note } = await openNote(tabs, 'Rome fought.');
  await note.getByText('Rome fought.').click();
  await page.keyboard.press('ControlOrMeta+ArrowRight');
  // The browser tells the editor where the caret went in a task of its own.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/html', '<table><tr><th>War</th><th>Years</th></tr><tr><td><b>First</b></td><td>264</td></tr></table>');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    // Firefox leaves out a clipboard given to the event's constructor.
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.querySelector('.ProseMirror')!.dispatchEvent(event);
  });
  const table = '| War | Years |\n| --- | --- |\n| **First** | 264 |';
  await expect.poll(() => saved(tab)).toBe(`Rome fought.\n\n${table}`);

  await note.getByRole('cell', { name: '264' }).click();
  await page.keyboard.type('!');
  await expect.poll(() => saved(tab)).toContain('264!');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => saved(tab)).toBe(`Rome fought.\n\n${table}`);
});

test('cells selected by dragging are cleared together, and the table keeps its shape', async ({ tabs }) => {
  const { tab, page, note } = await openNote(tabs, '| A | B |\n| --- | --- |\n| one | two |\n| three | four |');
  // A drag selects cells only once the table's tools have loaded, which says nothing on the page.
  await expect(async () => {
    await note.getByRole('cell', { name: 'one' }).click();
    await note.getByRole('cell', { name: 'one' }).hover();
    await page.mouse.down();
    await note.getByRole('cell', { name: 'three' }).hover();
    await page.mouse.up();
    await expect(note.locator('.selectedCell')).toHaveCount(2, { timeout: 500 });
  }).toPass();
  await page.keyboard.press('Backspace');

  await expect.poll(() => saved(tab)).toBe('| A | B |\n| --- | --- |\n|  | two |\n|  | four |');
});

test('a table wider than the note scrolls by itself', async ({ tabs }) => {
  const cells = (text: string) => `| ${Array.from({ length: 12 }, (_, at) => `${text} ${at}`).join(' | ')} |`;
  const { page, note } = await openNote(tabs, `${cells('Column')}\n${`| ${Array(12).fill('---').join(' | ')} |`}\n${cells('Cell')}`);
  await expect(note.getByRole('table')).toBeVisible();
  const box = note.locator('.note-table');
  expect(await box.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Enter in the link picker links a note in a cell, and after Escape goes down a row', async ({ tabs }) => {
  const { tab, page, note } = await openNote(tabs, wars);
  await tab.write('createNote', 'alice', 'n2', { title: 'Hannibal', content: 'He crossed the Alps.', tags: [], topicId: null });
  await note.getByRole('columnheader', { name: 'War' }).click();
  await page.keyboard.type(' [[Hanni');
  await expect(page.getByRole('option', { name: 'Hannibal' })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('!');

  await expect.poll(() => saved(tab)).toContain('War [[n2\\|Hannibal]]! | Years |');

  await page.keyboard.type(' [[Hanni');
  await expect(page.getByRole('option', { name: 'Hannibal' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.keyboard.type('?');

  await expect.poll(() => saved(tab)).toContain('| First? | 264 |');
  expect(await saved(tab)).toContain('Hannibal]]! [[Hanni | Years |');
});

test('a table stays drawn when the note a link in it names is written, and the link goes to that note', async ({ tabs }) => {
  const { tab, page, note } = await openNote(tabs, 'Rome fought.\n\n| War | Leader |\n| --- | --- |\n| Second | [[Hannibal]] |');
  await expect(note.getByRole('cell', { name: 'Hannibal' })).toBeVisible();

  await tab.write('writeLinkedNote', 'alice', 'hannibal', 'Hannibal');

  await expect(note.locator('[data-note-id="hannibal"]')).toHaveText('Hannibal');
  await expect(note.getByRole('columnheader')).toHaveText(['War', 'Leader']);
  await page.reload();
  await expect(note.getByRole('columnheader')).toHaveText(['War', 'Leader']);
  await note.locator('[data-note-id="hannibal"]').click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Hannibal');
});

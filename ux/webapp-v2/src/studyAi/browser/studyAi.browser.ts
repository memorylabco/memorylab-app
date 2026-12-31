import type { Page } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';
import { fakeAiRoute } from './fakeAiRoute';

const TOKEN = 'browser-token';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Study AI' });

async function ask(page: Page, question: string) {
  const box = panel(page).getByRole('textbox', { name: 'Ask Study AI' });
  await expect(box).toBeEnabled({ timeout: 15_000 });
  await box.fill(question);
  await panel(page).getByRole('button', { name: 'Send' }).click();
}

test('answers a question about the open note, reading another note through a tool, in this browser', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/notes/mito', { token: TOKEN });
  await tab.holds();
  await tab.write('createNote', 'alice', 'etc', { title: 'Electron transport chain', content: 'Pumps protons across.', tags: [], topicId: null });
  await tab.write('createNote', 'alice', 'mito', { title: 'Mitochondria', content: 'Cristae fold the inner membrane.', tags: [], topicId: null });
  await expect(tab.editor).toHaveText('Cristae fold the inner membrane.');

  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await expect(panel(tab.page)).toContainText('Reading Mitochondria');
  ai.callTools([{ id: 'call_1', name: 'search_notes', arguments: '{"query":"electron"}' }]);
  ai.reply(['The chain ', 'pumps protons.']);
  await ask(tab.page, 'What does the chain do?');

  await expect(panel(tab.page)).toContainText('The chain pumps protons.');
  const [first, second] = ai.stream();
  expect(first!.body.messages.at(-1)!.content).toContain('Cristae fold the inner membrane.');
  const answered = second!.body.messages.find((message) => message.role === 'tool');
  expect(answered?.toolCallId).toBe('call_1');
  expect(answered?.content).toContain('Pumps protons across.');
});

test('a question it asked still waits after a reload, and the answer carries the run on', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  ai.callTools([{ id: 'call_1', name: 'ask_user', arguments: '{"question":"Which deck?"}' }]);
  await ask(tab.page, 'File my note');
  await expect(panel(tab.page)).toContainText('Which deck?');

  await tab.page.reload();
  await tab.page.waitForFunction(() => 'app' in window);
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await panel(tab.page).getByRole('button', { name: 'New thread', exact: true }).click();
  await tab.page.getByRole('menuitem', { name: /File my note/ }).click();

  await expect(panel(tab.page)).toContainText('Which deck?');
  ai.reply('Filed in Cell Biology.');
  await panel(tab.page).getByRole('textbox', { name: 'Your answer' }).fill('Cell Biology');
  await panel(tab.page).getByRole('button', { name: 'Answer' }).click();

  await expect(panel(tab.page)).toContainText('Filed in Cell Biology.');
  expect(ai.stream().at(-1)!.body.messages).toContainEqual({ role: 'user', content: '[Clarification: "Which deck?" → "Cell Biology"]' });
});

test('follows each new answer down a conversation longer than the panel', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  const long = (n: number) => Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1} of answer ${n}.`).join('\n\n');

  for (const n of [1, 2, 3]) {
    ai.reply(long(n));
    await ask(tab.page, `Question ${n}`);
    await expect(panel(tab.page).getByText(`Paragraph 12 of answer ${n}.`)).toBeInViewport();
  }
});

test('a request in flight ends cleanly when the connection drops, and Study AI is back once online', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  ai.hold();
  await ask(tab.page, 'What do mitochondria do?');
  await expect(panel(tab.page).getByRole('status')).toBeVisible();
  await expect.poll(() => ai.stream().length).toBe(1);

  await context.setOffline(true);
  await ai.drop();

  await expect(panel(tab.page).getByRole('heading', { name: 'Study AI needs a connection' })).toBeVisible();
  await expect(panel(tab.page).getByRole('status')).toHaveCount(0);
  await expect(panel(tab.page).getByRole('alert')).toHaveCount(0);
  await expect(panel(tab.page).getByRole('textbox', { name: 'Ask Study AI' })).toBeDisabled();

  await context.setOffline(false);
  ai.reply('They make ATP.');
  await ask(tab.page, 'What do mitochondria do?');
  await expect(panel(tab.page)).toContainText('They make ATP.');
});

test('a table wider than the panel scrolls inside it and takes focus, and a formula is drawn', async ({ api, browserName, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  const panel = tab.page.getByRole('complementary', { name: 'Study AI' });
  const box = panel.getByRole('textbox', { name: 'Ask Study AI' });
  await expect(box).toBeEnabled({ timeout: 15_000 });
  const row = (cell: string) => `| ${Array.from({ length: 8 }, (_, i) => `${cell} ${i + 1}`).join(' | ')} |`;
  ai.reply(`${row('Column')}\n|${' --- |'.repeat(8)}\n${row('Value')}\n\n\\[ x = \\frac{1}{2} \\]`);
  await box.fill('Compare them');
  await panel.getByRole('button', { name: 'Send' }).click();

  // The saved answer replaces the one being written, with a table of its own.
  const answer = panel.getByRole('group', { name: 'Answer' });
  const table = answer.getByRole('table');
  await expect(table).toBeVisible({ timeout: 15_000 });
  await expect(answer.locator('.katex-html .mfrac')).toBeVisible();
  const width = await panel.evaluate((element) => [element.scrollWidth, element.clientWidth]);
  expect(width[0]).toBe(width[1]);
  const last = table.getByRole('columnheader', { name: 'Column 8' });
  await expect(last).not.toBeInViewport();
  await table.locator('..').focus();
  await expect(table.locator('..')).toBeFocused();
  // Playwright's WebKit scrolls nothing for an arrow key, on any page.
  if (browserName !== 'webkit') {
    await tab.page.keyboard.press('ArrowRight');
    await expect.poll(() => table.locator('..').evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  }
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
});

test('a formula in a sentence wider than the panel scrolls by itself, and a short one sits on its line', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  const panel = tab.page.getByRole('complementary', { name: 'Study AI' });
  const box = panel.getByRole('textbox', { name: 'Ask Study AI' });
  await expect(box).toBeEnabled({ timeout: 15_000 });
  const sum = Array.from({ length: 50 }, () => 'a').join(' + ');
  ai.reply(`Take $x$ first.\n\nThen $${sum} + b$ and $\\frac{${sum}}{2}$ follow.`);
  await box.fill('Add them');
  await panel.getByRole('button', { name: 'Send' }).click();

  const answer = panel.getByRole('group', { name: 'Answer' });
  await expect(answer.locator('.katex-html')).toHaveCount(3, { timeout: 15_000 });
  const body = await panel.locator('.study-ai-body').evaluate((element) => [element.scrollWidth, element.clientWidth]);
  expect(body[0]).toBe(body[1]);
  const layout = await answer.evaluate((element) => {
    const [short] = element.querySelectorAll('.formula-inline');
    const line = document.createRange();
    line.selectNodeContents(short!.parentElement!.firstChild!);
    return {
      wide: [...element.querySelectorAll('.formula-inline')].map((formula) => formula.getAttribute('tabindex')),
      apart: Math.abs(line.getBoundingClientRect().bottom - short!.getBoundingClientRect().bottom),
    };
  });
  expect(layout.wide[0]).toBeNull();
  expect(layout.wide[2]).toBe('0');
  expect(layout.apart).toBeLessThan(6);
});

test('a question cut off by a reload can be asked again, and not while another tab still answers it', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const open = async () => {
    const tab = await tabs.openApp('/', { token: TOKEN });
    await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
    return { tab, panel: tab.page.getByRole('complementary', { name: 'Study AI' }) };
  };
  // The thread is named after its first message, as the fake gives no title.
  const openThread = async ({ tab, panel }: Awaited<ReturnType<typeof open>>) => {
    await panel.getByRole('button', { name: 'New thread', exact: true }).click();
    await tab.page.getByRole('menuitem', { name: /Why do cristae/ }).click();
    await expect(panel.getByRole('log').getByText('Why do cristae matter?')).toBeVisible();
  };
  const first = await open();
  const box = first.panel.getByRole('textbox', { name: 'Ask Study AI' });
  await expect(box).toBeEnabled({ timeout: 15_000 });
  ai.hold();
  await box.fill('Why do cristae matter?');
  await first.panel.getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => ai.stream().length).toBe(1);

  const second = await open();
  await openThread(second);
  await expect(second.panel.getByRole('textbox', { name: 'Ask Study AI' })).toBeEnabled({ timeout: 15_000 });
  await expect(second.panel.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await second.tab.close();

  await first.tab.page.reload();
  await first.tab.page.waitForFunction(() => 'app' in window);
  await first.tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await openThread(first);
  ai.reply('More room.');
  await first.panel.getByRole('button', { name: 'Try again' }).click({ timeout: 15_000 });

  await expect(first.panel).toContainText('More room.');
  await expect(first.panel.getByRole('log').getByText('Why do cristae matter?')).toHaveCount(1);
  expect(ai.stream()[1]!.body.messages).toEqual(ai.stream()[0]!.body.messages);
});

/** A question that failed, open in two tabs. */
async function failedInTwoTabs(tabs: Tabs) {
  const open = async () => {
    const tab = await tabs.openApp('/', { token: TOKEN });
    await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
    const panel = tab.page.getByRole('complementary', { name: 'Study AI' });
    await expect(panel.getByRole('textbox', { name: 'Ask Study AI' })).toBeEnabled({ timeout: 15_000 });
    return { tab, panel, again: panel.getByRole('button', { name: 'Try again' }) };
  };
  const first = await open();
  // With no reply queued, the request fails.
  await first.panel.getByRole('textbox', { name: 'Ask Study AI' }).fill('Why do cristae matter?');
  await first.panel.getByRole('button', { name: 'Send' }).click();
  await expect(first.again).toBeVisible();
  const second = await open();
  await second.panel.getByRole('button', { name: 'New thread', exact: true }).click();
  await second.tab.page.getByRole('menuitem', { name: /Why do cristae/ }).click();
  await expect(second.again).toBeVisible();
  return { first, second };
}

test('Try again pressed in two tabs asks the question once, and both show the answer', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const { first, second } = await failedInTwoTabs(tabs);

  const answer = ai.replyLater('More room.');
  await first.again.click();
  await expect.poll(() => ai.stream().length).toBe(2);
  await second.again.click();
  await expect(second.panel.getByRole('button', { name: 'Stop' })).toBeVisible();
  // Long enough for the second tab to have asked too.
  await second.tab.page.waitForTimeout(1500);
  expect(ai.stream()).toHaveLength(2);
  answer();

  await expect(first.panel).toContainText('More room.');
  await expect(second.panel).toContainText('More room.');
  await expect(second.panel.getByRole('button', { name: 'Send' })).toBeVisible();
  expect(ai.stream()).toHaveLength(2);
});

test('Try again under a question another tab has moved on from asks nothing, and shows the thread as it is now', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const { first, second } = await failedInTwoTabs(tabs);
  ai.reply('More room.');
  await first.again.click();
  await expect(first.panel).toContainText('More room.');
  await first.panel.getByRole('textbox', { name: 'Ask Study AI' }).fill('And the matrix?');
  await first.panel.getByRole('button', { name: 'Send' }).click();
  await expect(first.again).toBeVisible();
  expect(ai.stream()).toHaveLength(3);

  await second.again.click();

  await expect(second.panel).toContainText('And the matrix?');
  await expect(second.panel).toContainText('More room.');
  await expect(second.again).toBeVisible();
  expect(ai.stream()).toHaveLength(3);
});

test('a question stopped while it waits for another tab to finish is not asked', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const { first, second } = await failedInTwoTabs(tabs);
  const answer = ai.replyLater('More room.');
  await first.again.click();
  await expect.poll(() => ai.stream().length).toBe(2);

  await second.panel.getByRole('textbox', { name: 'Ask Study AI' }).fill('And the matrix?');
  await second.panel.getByRole('button', { name: 'Send' }).click();
  await second.panel.getByRole('button', { name: 'Stop' }).click();

  await expect(second.panel.getByRole('button', { name: 'Send' })).toBeVisible();
  answer();
  await expect(first.panel).toContainText('More room.');
  // Long enough for the second tab to have asked once the first let go.
  await second.tab.page.waitForTimeout(1500);
  expect(ai.stream()).toHaveLength(2);
});

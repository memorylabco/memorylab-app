import type { Page } from '@playwright/test';

import { expect, test, type AppTab } from '../../storage/browser/fixtures';
import { fakeAiRoute } from './fakeAiRoute';

const TOKEN = 'browser-token';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Study AI' });
const card = (page: Page, name: string) => panel(page).getByRole('group', { name });

async function ask(page: Page, question: string) {
  const box = panel(page).getByRole('textbox', { name: 'Ask Study AI' });
  await expect(box).toBeEnabled({ timeout: 15_000 });
  await box.fill(question);
  await panel(page).getByRole('button', { name: 'Send' }).click();
}

const call = (id: string, name: string, args: Record<string, unknown>) => ({ id, name, arguments: JSON.stringify(args) });

// The thread is named after its first message, as the fake gives no title.
async function reopenAfterReload(tab: AppTab, thread: string) {
  await tab.page.reload();
  await tab.page.waitForFunction(() => 'app' in window);
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await panel(tab.page).getByRole('button', { name: 'New thread', exact: true }).click();
  await tab.page.getByRole('menuitem', { name: new RegExp(thread) }).click();
}

const titled = async (tab: AppTab, title: string) => (await tab.read('allNotes', 'alice')).filter((note) => note.title === title);

test('a change waits through a reload, applies once, and Undo after a sync puts the originals back on the server', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN, syncEveryMs: 300 });
  await tab.holds();
  await tab.write('createNote', 'alice', 'sleep', { title: 'Sleep', content: 'Stages of sleep.', tags: ['brain'], topicId: null, isArchived: false });
  await expect.poll(() => api.server.get('sleep')?.title).toBe('Sleep');
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  ai.callTools([
    call('call_1', 'create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }),
    call('call_2', 'update_note', { id: 'sleep', title: 'Sleep stages', addTags: ['rest'] }),
  ]);
  await ask(tab.page, 'Tidy up sleep');
  await expect(card(tab.page, '2 changes to review')).toBeVisible();

  await reopenAfterReload(tab, 'Tidy up sleep');
  ai.reply('Done.');
  await card(tab.page, '2 changes to review').getByRole('button', { name: 'Apply 2 changes' }).click();

  await expect(panel(tab.page)).toContainText('Done.');
  expect(await titled(tab, 'Spindles')).toHaveLength(1);
  await expect.poll(() => api.server.get('sleep')?.title).toBe('Sleep stages');
  const created = (await titled(tab, 'Spindles'))[0]!.id;
  await expect.poll(() => api.server.get(created)?._deleted).toBe(false);

  await card(tab.page, '2 changes applied').getByRole('button', { name: 'Undo' }).click();

  await expect(card(tab.page, 'Changes undone')).toBeVisible();
  await expect.poll(() => api.server.get('sleep')?.title).toBe('Sleep');
  expect(api.server.get('sleep')?.tags).toEqual(['brain']);
  await expect.poll(() => api.server.get(created)?._deleted).toBe(true);
});

test('Cancel after a reload applies nothing, and tells Study AI', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.write('createNote', 'alice', 'naps', { title: 'Naps', content: 'Short sleep.', tags: [], topicId: null, isArchived: false });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  ai.callTools([call('call_1', 'archive_note', { id: 'naps' })]);
  await ask(tab.page, 'Archive naps');
  await expect(card(tab.page, '1 change to review')).toBeVisible();

  await reopenAfterReload(tab, 'Archive naps');
  ai.reply('Left it.');
  await card(tab.page, '1 change to review').getByRole('button', { name: 'Cancel' }).click();

  await expect(panel(tab.page)).toContainText('Left it.');
  await expect(card(tab.page, 'Changes cancelled')).toBeVisible();
  expect(await tab.read('getDocument', 'alice', 'naps')).toMatchObject({ isArchived: false });
  expect(ai.stream().at(-1)!.body.messages).toContainEqual(expect.objectContaining({ role: 'tool', content: 'User declined.' }));
});

test('an edit after a reload applies as edited', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.write('createNote', 'alice', 'naps', { title: 'Naps', content: 'Short sleep.', tags: [], topicId: null, isArchived: false });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  ai.callTools([
    call('call_1', 'create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }),
    call('call_2', 'archive_note', { id: 'naps' }),
  ]);
  await ask(tab.page, 'Spindles and naps');
  await expect(card(tab.page, '2 changes to review')).toBeVisible();

  await reopenAfterReload(tab, 'Spindles and naps');
  const review = card(tab.page, '2 changes to review');
  await review.getByRole('button', { name: 'Edit' }).click();
  await review.getByRole('checkbox', { name: 'Archive Naps' }).uncheck();
  await review.getByRole('textbox', { name: 'Title' }).fill('Sleep spindles');
  ai.reply('Added.');
  await review.getByRole('button', { name: 'Apply 1 change' }).click();

  await expect(panel(tab.page)).toContainText('Added.');
  expect(await titled(tab, 'Sleep spindles')).toHaveLength(1);
  expect(await titled(tab, 'Spindles')).toHaveLength(0);
  expect(await tab.read('getDocument', 'alice', 'naps')).toMatchObject({ isArchived: false });
});

async function openThread(page: Page, thread: string) {
  await page.getByRole('button', { name: 'Open Study AI' }).click();
  await panel(page).getByRole('button', { name: 'New thread', exact: true }).click();
  await page.getByRole('menuitem', { name: new RegExp(thread) }).click();
}

test('Apply in a second tab, after the first applied, applies nothing and shows the review the thread waits on now', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const first = await tabs.openApp('/', { token: TOKEN });
  await first.holds();
  await first.write('createNote', 'alice', 'naps', { title: 'Naps', content: 'Short sleep.', tags: [], topicId: null, isArchived: false });
  await first.page.getByRole('button', { name: 'Open Study AI' }).click();
  ai.callTools([call('call_1', 'archive_note', { id: 'naps' })]);
  await ask(first.page, 'Archive naps');
  await expect(card(first.page, '1 change to review')).toBeVisible();
  const second = await tabs.openApp('/', { token: TOKEN });
  await openThread(second.page, 'Archive naps');
  await expect(card(second.page, '1 change to review')).toContainText('Naps');

  ai.callTools([call('call_2', 'create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null })]);
  await card(first.page, '1 change to review').getByRole('button', { name: 'Apply 1 change' }).click();
  await expect(card(first.page, '1 change to review')).toContainText('Spindles');
  ai.reply('Created.');
  await card(second.page, '1 change to review').getByRole('button', { name: 'Apply 1 change' }).click();

  await expect(card(second.page, '1 change to review')).toContainText('Spindles');
  await expect(card(second.page, '1 change to review').getByRole('button', { name: 'Apply 1 change' })).toBeEnabled();
  expect(await titled(second, 'Spindles')).toHaveLength(0);
  expect(ai.stream()).toHaveLength(2);
});

test('a long rewrite opens at its first line, and Show all shows the rest', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  const lines = (line: (n: number) => string) => Array.from({ length: 60 }, (_, i) => line(i + 1)).join('\n\n');
  await tab.write('createNote', 'alice', 'naps', { title: 'Naps', content: lines((n) => `Jotted down in lecture ${n}`), tags: [], topicId: null, isArchived: false });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  ai.callTools([call('call_0', 'get_notes_by_id', { noteId: 'naps' })]);
  ai.callTools([call('call_1', 'update_note', { id: 'naps', content: lines((n) => `Point ${n}: rest restores attention.`) })]);
  await ask(tab.page, 'Rewrite naps');
  const review = card(tab.page, '1 change to review');
  const after = review.getByRole('group', { name: 'New text' });

  await expect(review).toBeVisible({ timeout: 15_000 });
  await expect(panel(tab.page).getByText('Nothing happens until you apply it.')).toBeInViewport({ ratio: 1 });
  await expect(after.getByText('Point 1: rest restores attention.')).toBeInViewport();
  await expect(after.getByText('Point 60: rest restores attention.')).not.toBeInViewport();
  await after.getByRole('button', { name: 'Show all' }).click();
  await expect(after.getByText('Point 1: rest restores attention.')).toBeInViewport();
  const last = after.getByText('Point 60: rest restores attention.');
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
});

test('asked to add to a long note, Study AI puts the whole note to the user, and says when a change removes some of it', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  // Longer than the model can write out in one answer.
  const start = 'The Krebs cycle runs in the matrix of the mitochondrion. '.repeat(500);
  const whole = `${start}Its acids start with citrate and end with oxaloacetate.`;
  const added = 'Hans Krebs described it in 1937.';
  await tab.write('createNote', 'alice', 'krebs', { title: 'Krebs cycle', content: whole, tags: [], topicId: null, isArchived: false });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  ai.callTools([call('call_1', 'search_notes', { query: 'Krebs cycle' })]);
  ai.callTools([call('call_2', 'update_note', { id: 'krebs', content: `${start.slice(0, 500)} ${added}` })]);
  ai.callTools([call('call_3', 'update_note', { id: 'krebs', add: { text: added, where: 'end' } })]);
  await ask(tab.page, 'Add to my note on the Krebs cycle that Hans Krebs described it in 1937');
  const review = card(tab.page, '1 change to review');

  await expect(review.getByRole('insertion')).toHaveText(added);
  await expect(review.getByRole('deletion')).toHaveCount(0);
  await expect(review).not.toContainText('removing');
  ai.reply('Added.');
  await review.getByRole('button', { name: 'Apply 1 change' }).click();
  await expect(panel(tab.page)).toContainText('Added.');
  expect((await tab.read('getDocument', 'alice', 'krebs'))?.content).toBe(`${whole} ${added}`);

  ai.callTools([call('call_4', 'get_notes_by_id', { noteId: 'krebs' })]);
  ai.callTools([call('call_5', 'update_note', { id: 'krebs', content: `${start}${added}` })]);
  await ask(tab.page, 'Tidy it up');

  await expect(card(tab.page, '1 change to review')).toContainText('Change its text, removing 9 words');
});

test('asked to change words in a note, Study AI shows the old ones taken out, and they are gone once applied', async ({ api, context, tabs }) => {
  api.accept(TOKEN);
  const ai = await fakeAiRoute(context, TOKEN);
  const tab = await tabs.openApp('/', { token: TOKEN });
  await tab.holds();
  await tab.write('createNote', 'alice', 'tides', { title: 'Tides', content: 'Spring tides are the highest. They come about 7 days apart.', tags: [], topicId: null, isArchived: false });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  ai.callTools([call('call_1', 'update_note', { id: 'tides', replace: [{ old: 'about 7 days', new: 'roughly a week' }] })]);
  await ask(tab.page, 'Change "about 7 days" to "roughly a week" in my note on tides');
  const review = card(tab.page, '1 change to review');

  await expect(review.getByRole('deletion')).toHaveText('about 7 days');
  await expect(review.getByRole('insertion')).toHaveText('roughly a week');
  ai.reply('Changed.');
  await review.getByRole('button', { name: 'Apply 1 change' }).click();

  await expect(panel(tab.page)).toContainText('Changed.');
  expect((await tab.read('getDocument', 'alice', 'tides'))?.content).toBe('Spring tides are the highest. They come roughly a week apart.');
});

/** Cuts the page off from storage as it saves the approved changes: once they are sent, or in their place. */
function cutOffPage() {
  const { postMessage } = Worker.prototype;
  let cut = false;
  Worker.prototype.postMessage = function (this: Worker, message: { kind?: string; call?: { name: string } }, ...rest: []) {
    const when = message.call?.name.startsWith('applyStudyAi') ? sessionStorage.getItem('cut-off') : null;
    if (when === 'before') cut = true;
    if (!cut) postMessage.call(this, message, ...rest);
    if (when) cut = true;
    sessionStorage.removeItem(when ? 'cut-off' : '');
  };
}

for (const when of ['after', 'before'] as const) {
  test(`a page reloaded just ${when} its approved changes are saved leaves them made once, with the thread going on`, async ({ api, context, tabs }) => {
    api.accept(TOKEN);
    const ai = await fakeAiRoute(context, TOKEN);
    await context.addInitScript(cutOffPage);
    const tab = await tabs.openApp('/', { token: TOKEN });
    await tab.holds();
    await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
    ai.callTools([call('call_1', 'create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null })]);
    await ask(tab.page, 'Add spindles');
    await tab.page.evaluate((when) => sessionStorage.setItem('cut-off', when), when);
    await card(tab.page, '1 change to review').getByRole('button', { name: 'Apply 1 change' }).click();
    await expect.poll(() => tab.page.evaluate(() => sessionStorage.getItem('cut-off'))).toBeNull();
    // Another tab reads the notes, as this one is cut off from them.
    const other = await tabs.openApp('/', { token: TOKEN, hidden: true });
    await expect.poll(async () => (await titled(other, 'Spindles')).length).toBe(when === 'after' ? 1 : 0);

    await reopenAfterReload(tab, 'Add spindles');
    ai.reply('Added.');
    if (when === 'after') await expect(card(tab.page, '1 change applied')).toContainText('Create note Spindles');
    await panel(tab.page).getByRole('button', { name: 'Try again' }).click();

    await expect(panel(tab.page)).toContainText('Added.');
    await expect(card(tab.page, '1 change applied')).toBeVisible();
    expect(await titled(tab, 'Spindles')).toHaveLength(1);
    const { messages } = ai.stream().at(-1)!.body;
    expect(messages.filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content!).title)).toEqual(['Spindles']);
    await card(tab.page, '1 change applied').getByRole('button', { name: 'Undo' }).click();
    await expect(card(tab.page, 'Changes undone')).toBeVisible();
    expect(await titled(tab, 'Spindles')).toHaveLength(0);
  });
}

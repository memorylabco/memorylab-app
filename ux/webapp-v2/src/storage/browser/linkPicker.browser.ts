import type { Route } from '@playwright/test';

import { expect, test, type AppTab } from './fixtures';

const note = (title: string, content = '') => ({ title, content, tags: [], topicId: null });

async function openNote(open: () => Promise<AppTab>) {
  const tab = await open();
  await tab.write('createNote', 'alice', 'n2', note('Krebs cycle', 'Acetyl-CoA joins oxaloacetate.'));
  await tab.write('createNote', 'alice', 'n3', note('Krebs, in brief', 'Eight steps.'));
  await tab.write('createNote', 'alice', 'n4', note('Electron transport chain', 'NADH gives up electrons.'));
  await tab.write('createNote', 'alice', 'n1', note('Respiration', 'Each pyruvate feeds the'));
  await expect(tab.editor).toHaveText('Each pyruvate feeds the');
  await tab.editor.click();
  await tab.page.keyboard.press('End');
  return tab;
}

const picker = (tab: AppTab) => tab.page.getByRole('listbox', { name: 'Link a note' });
const highlighted = (tab: AppTab) => picker(tab).getByRole('option', { selected: true });
const saved = (tab: AppTab) => expect.poll(async () => (await tab.read('getDocument', 'alice', 'n1'))?.content, { timeout: 10_000 });

// The content API's relate presets, playing a model that finds the electron transport chain related.
async function fakeRelate(tab: AppTab, sent: string[]) {
  await tab.page.route('**/api/ai/completion', async (route: Route) => {
    const body = route.request().postDataJSON() as { preset: string; messages: { content: string }[] };
    sent.push(body.preset);
    const prompt = body.messages[0]!.content;
    const index = (line: RegExp) => Number(line.exec(prompt)?.[1] ?? -1);
    const text =
      body.preset === 'relate-recall'
        ? { indices: [index(/^(\d+): Electron transport chain$/m)] }
        : {
            matches: [
              { index: index(/^(\d+): ### Electron transport chain$/m), relationType: 'same_domain', confidence: 0.9, explanation: 'uses its NADH' },
            ],
          };
    await route.fulfill({ json: { text: JSON.stringify(text) }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
}

test('while the picker is open, Up, Down and Enter move through it and link a note, and typing still filters it', async ({ tabs }) => {
  const tab = await openNote(() => tabs.openApp('/notes/n1'));
  await fakeRelate(tab, []);

  await tab.page.keyboard.type(' [[kreb');
  await expect(picker(tab)).toBeVisible();
  const first = await highlighted(tab).getAttribute('aria-label');
  await tab.page.keyboard.press('ArrowDown');
  await expect(highlighted(tab)).not.toHaveAttribute('aria-label', first!);
  await tab.page.keyboard.press('ArrowUp');
  await expect(highlighted(tab)).toHaveAttribute('aria-label', first!);
  await tab.page.keyboard.type('s c');
  await expect(picker(tab).getByRole('group', { name: 'Title matches' }).getByRole('option')).toHaveCount(1);
  await tab.page.keyboard.press('Enter');
  await tab.page.keyboard.type(' next');

  await expect(picker(tab)).toBeHidden();
  await saved(tab).toBe('Each pyruvate feeds the [[n2|Krebs cycle]] next');
});

test('Escape closes the picker and leaves [[ as typed, and the editor has its keys back', async ({ tabs }) => {
  const tab = await openNote(() => tabs.openApp('/notes/n1'));
  await fakeRelate(tab, []);

  await tab.page.keyboard.type(' [[kreb');
  await expect(picker(tab)).toBeVisible();
  await tab.page.keyboard.press('Escape');
  await expect(picker(tab)).toBeHidden();
  await tab.page.keyboard.press('Enter');
  await tab.page.keyboard.type('Next');

  await saved(tab).toBe('Each pyruvate feeds the [[kreb\n\nNext');
});

test('the picker suggests notes related by meaning, and only finds notes by title while offline', async ({ tabs, context }) => {
  const tab = await openNote(() => tabs.openApp('/notes/n1'));
  const sent: string[] = [];
  await fakeRelate(tab, sent);

  await tab.page.keyboard.type(' [[kreb');
  const byMeaning = picker(tab).getByRole('group', { name: 'Related by meaning' });
  await expect(byMeaning.getByRole('option', { name: 'Electron transport chain' })).toBeVisible();
  expect(sent).toEqual(['relate-recall', 'relate-rerank']);
  await tab.page.keyboard.press('Escape');
  for (const _ of ' [[kreb') await tab.page.keyboard.press('Backspace');

  await context.setOffline(true);
  await tab.page.keyboard.type(' [[elec');
  await expect(picker(tab).getByText(/You’re offline, so AI suggestions are paused/)).toBeVisible();
  await expect(picker(tab).getByRole('option', { name: 'Electron transport chain' })).toBeVisible();
  await tab.page.keyboard.press('Enter');

  await saved(tab).toBe('Each pyruvate feeds the [[n4|Electron transport chain]]');
  expect(sent).toEqual(['relate-recall', 'relate-rerank']);
});

test('the picker leaves the line being typed on uncovered when the query wraps onto another line', async ({ tabs }) => {
  const tab = await openNote(() => tabs.openApp('/notes/n1'));
  await fakeRelate(tab, []);

  await tab.page.keyboard.type(' [[krebs cycle, which runs in the matrix of the mitochondria and makes NADH for the chain');
  await expect(picker(tab)).toBeVisible();

  // The last line of the tinted query is the one the caret is on.
  const clear = async () => {
    const caret = await tab.editor.locator('.note-link-typing').evaluate((query) => {
      const { top, bottom } = [...query.getClientRects()].at(-1)!;
      return { top, bottom };
    });
    const box = (await tab.page.locator('.link-picker').boundingBox())!;
    return box.y >= caret.bottom || box.y + box.height <= caret.top;
  };
  await expect.poll(clear).toBe(true);
});

test('the picker stays on screen where neither side of the caret has room for it all, and shows the option highlighted', async ({ tabs }) => {
  const tab = await tabs.openApp('/notes/n1');
  await tab.page.setViewportSize({ width: 1280, height: 520 });
  for (const n of [1, 2, 3, 4, 5, 6]) await tab.write('createNote', 'alice', `k${n}`, note(`Krebs cycle, part ${n}`, 'A step.'));
  await tab.write('createNote', 'alice', 'n1', note('Respiration', 'Each pyruvate feeds the'));
  await expect(tab.editor).toHaveText('Each pyruvate feeds the');
  await tab.editor.click();
  await tab.page.keyboard.press('End');
  await fakeRelate(tab, []);
  // Halfway down the screen, where the picker fits neither above the caret nor below it.
  await tab.editor.locator('p').evaluate((paragraph) => paragraph.scrollIntoView({ block: 'center' }));

  await tab.page.keyboard.type(' [[kreb');
  await expect(picker(tab)).toBeVisible();
  await expect(tab.page.locator('.link-picker')).toBeInViewport({ ratio: 1 });
  await tab.page.keyboard.press('ArrowUp');

  await expect(highlighted(tab)).toHaveAttribute('aria-label', 'Create note “kreb”');
  await expect(highlighted(tab)).toBeInViewport({ ratio: 1 });
});

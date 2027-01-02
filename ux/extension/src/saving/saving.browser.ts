import { expect } from '@playwright/test';
import type { Chrome } from '../browser/chrome';
import { readArticle, select, signIn, test } from '../browser/reading';

const article = 'https://site.example/cost';

// Playwright can't press the browser's own menu, so this stands in for the press, and the icon's gives access to the tab.
const pressMenuItem = ({ worker }: Chrome) =>
  worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://site.example/*' });
    (chrome.contextMenus.onClicked as any).dispatch({ menuItemId: 'save-selection', frameId: 0, selectionText: 'not read from the page' }, tab);
  });

test('a selection is read from a real page with the text around it, and its note shows in the panel', async ({ openChrome, sent }) => {
  const browser = await openChrome();
  await signIn(browser);
  const { page, panel } = await readArticle(
    browser,
    article,
    `<title>Opportunity cost explained</title>
      <style>.gone { display: none } .unseen { visibility: hidden } .faded { opacity: 0 }</style>
      <nav>Menu</nav>
      <p>${'Economics is about choices. '.repeat(10)}</p>
      <p>Every choice has a cost.<br>It is <span id="chosen">the next <b>best</b> alternative</span> you give up.</p>
      <p class="gone">Hidden</p><p class="unseen">Hidden too</p><p class="faded">And this</p><script>const notText = 1;</script>
      <ul><li>${'One more line. '.repeat(20)}</li><li>Too far</li></ul>`,
  );
  await select(page, '#chosen');

  await pressMenuItem(browser);

  const note = panel.getByRole('article', { name: 'Saved note' });
  await expect(note.getByText('the next best alternative', { exact: true })).toBeVisible();
  await note.getByRole('button', { name: /^Flashcard drafted for revision/ }).click();
  await expect(note.getByText('What is opportunity cost?')).toBeVisible();
  expect(sent.map(({ path }) => path)).toEqual(['/api/ai/selection-note', '/api/sync/push']);
  expect(sent[0]!.body).toEqual({
    selection: 'the next best alternative',
    before: `${'Economics is about choices. '.repeat(10).trim()}\nEvery choice has a cost. It is`,
    after: `you give up.\n${'One more line. '.repeat(20).trim()}`,
    pageTitle: 'Opportunity cost explained',
    url: article,
  });
  expect(sent[1]!.body).toMatchObject([{ newDocumentState: { title: 'Opportunity cost', topicId: 'econ', flashcard: { front: 'What is opportunity cost?' } } }]);
});

test('the shortcut has a key, which Chrome lets the person change', async ({ openChrome }) => {
  const { worker } = await openChrome();

  const commands = await worker.evaluate(() => chrome.commands.getAll());

  expect(commands).toContainEqual(expect.objectContaining({ name: 'save-selection', shortcut: expect.stringMatching(/Alt\+Shift\+S|⌥⇧S/) }));
});

// Chrome keeps what was selected in each frame.
for (const [what, child, saved] of [
  ['saves what was selected last, in a frame', 'https://site.example/child', 'ChildFrame'],
  ['saves nothing when that is in a frame it can\'t read', 'https://other.example/child', undefined],
] as const) {
  test(`the shortcut ${what}`, async ({ openChrome, sent }) => {
    const browser = await openChrome();
    await signIn(browser);
    await browser.context.route(child, (route) => route.fulfill({ contentType: 'text/html', body: '<p><span>ChildFrame</span></p>' }));
    const { page, panel } = await readArticle(browser, article, `<p><span>MainDocument</span></p><iframe src="${child}"></iframe>`);
    await page.bringToFront();
    await page.getByText('MainDocument').dblclick();
    await page.frameLocator('iframe').getByText('ChildFrame').dblclick();

    await browser.worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url });
      (chrome.commands.onCommand as any).dispatch('save-selection', tab);
    }, article);

    if (saved) await expect(panel.getByRole('article', { name: 'Saved note' }).getByText(saved)).toBeVisible();
    else await expect(panel.getByText(/found no selected text/)).toBeVisible();
    expect(sent.filter(({ path }) => path === '/api/ai/selection-note').map(({ body }) => body.selection)).toEqual(saved ? [saved] : []);
  });
}

import { schedulingSettings } from '@memorylab/core';
import type { Page } from '@playwright/test';

import { expect, test, type AppTab, type Tabs } from '../../storage/browser/fixtures';

const titles = [
  'Mitochondria',
  'IMG_20261231_'.repeat(16),
  'Why the inner membrane folds into cristae, and what that does for the electron transport chain that makes most ATP',
  '🧬 細胞呼吸とミトコンドリア التنفس الخلوي',
  'Glycolysis',
  'The Krebs cycle',
];

/** Opens Home with this many notes, the first `hard` of them found hard. */
async function openHome(tabs: Tabs, { notes, hard }: { notes: number; hard: number }) {
  const seeding = await tabs.openApp('/');
  await seeding.holds();
  for (let n = 0; n < notes; n++) {
    await seeding.write('createDocument', { id: `n${n}`, userId: 'alice', contentType: 'note', title: titles[n]!, content: 'Text.' });
    if (n < hard) await seeding.write('saveRating', 'alice', `n${n}`, 'Hard', { kind: 'recall' }, schedulingSettings(), new Date());
  }
  await seeding.close();
  const tab = await tabs.openApp('/');
  await expect(tab.page.getByRole('region', { name: 'Notes you found hard' })).toBeVisible({ timeout: 15_000 });
  return tab;
}

/** Where the region's card, its rows, its message and its link or button are, in pixels from the card's top. */
const cardOf = (page: Page, name: string) =>
  page.getByRole('region', { name }).evaluate((region) => {
    const bordered = [...region.querySelectorAll('*')].find((element) => getComputedStyle(element).borderLeftWidth !== '0px');
    const card = (bordered ?? region).getBoundingClientRect();
    const round = (pixels: number) => Math.round(pixels * 10) / 10;
    const spot = (element: Element) => {
      const { top, bottom, height } = element.getBoundingClientRect();
      return { top: round(top - card.top), height: round(height), toBottom: round(card.bottom - bottom) };
    };
    const rows = [...region.querySelectorAll('li, a[href^="/notes/"]')].map(spot);
    const action = region.querySelector('a[href="/notes"], a[href^="/revision/session"]');
    const message = [...region.querySelectorAll('p')].map(spot)[0];
    return { top: round(card.top), bottom: round(card.bottom), height: round(card.height), rows, action: action ? spot(action) : undefined, message };
  });

const pairOf = async ({ page }: AppTab) => ({
  recent: await cardOf(page, 'Recently captured'),
  hard: await cardOf(page, 'Notes you found hard'),
});

const sidebar = (tab: AppTab, name: string | RegExp) => tab.page.getByRole('button', { name }).click();

for (const [what, counts, shown] of [
  ['both full', { notes: 6, hard: 6 }, { recent: 5, hard: 5 }],
  ['one note found hard', { notes: 5, hard: 1 }, { recent: 5, hard: 1 }],
  ['no note found hard', { notes: 5, hard: 0 }, { recent: 5, hard: 0 }],
  ['one note in each', { notes: 1, hard: 1 }, { recent: 1, hard: 1 }],
  ['no notes', { notes: 0, hard: 0 }, { recent: 0, hard: 0 }],
] as const) {
  test(`Recently captured and Notes you found hard are one height side by side, their rows level, with ${what}`, async ({ tabs }) => {
    const tab = await openHome(tabs, counts);

    for (const [width, collapsed] of [[1440, false], [1280, false], [1136, false], [1440, true], [1280, true]] as const) {
      await tab.page.setViewportSize({ width, height: 900 });
      if (collapsed) await sidebar(tab, /^Hide sidebar/);
      const { recent, hard } = await pairOf(tab);
      const at = `at ${width} pixels wide, the sidebar ${collapsed ? 'collapsed' : 'open'}`;

      expect.soft([hard.top, hard.bottom], at).toEqual([recent.top, recent.bottom]);
      expect.soft([recent.rows.length, hard.rows.length], at).toEqual([shown.recent, shown.hard]);
      const fewer = Math.min(shown.recent, shown.hard);
      const level = (rows: typeof recent.rows) => rows.slice(0, fewer).map(({ top, height }) => ({ top, height }));
      expect.soft(level(hard.rows), at).toEqual(level(recent.rows));
      expect.soft(new Set([...recent.rows, ...hard.rows].map((row) => row.height)).size, at).toBeLessThanOrEqual(1);

      for (const card of [recent, hard]) {
        if (card.rows.length) expect.soft(card.rows[0]!.top, at).toBeLessThanOrEqual(1);
        else expect.soft(card.message?.top, at).toBeLessThanOrEqual(16);
      }
      expect.soft(recent.action?.toBottom, at).toBeLessThanOrEqual(20);
      if (shown.hard) expect.soft(hard.action, at).toEqual(recent.action);
      else expect.soft(hard.action, at).toBeUndefined();

      if (collapsed) await sidebar(tab, 'Show sidebar');
    }
  });
}

test('Recently captured and Notes you found hard are each as tall as what they hold once one is above the other', async ({ tabs }) => {
  const tab = await openHome(tabs, { notes: 5, hard: 1 });
  const stacked = async (at: string) => {
    await expect.poll(async () => (await pairOf(tab)).hard.top - (await pairOf(tab)).recent.bottom, at).toBeGreaterThan(0);
    for (const card of Object.values(await pairOf(tab))) {
      const last = card.rows.at(-1)!;
      expect.soft(card.action!.top - (last.top + last.height), at).toBeLessThanOrEqual(20);
      expect.soft(card.action!.toBottom, at).toBeLessThanOrEqual(20);
    }
  };

  await tab.page.setViewportSize({ width: 800, height: 900 });
  await stacked('at 800 pixels wide');
  await tab.page.setViewportSize({ width: 1280, height: 900 });
  await tab.page.getByRole('button', { name: 'Open Study AI' }).click();
  await stacked('beside Study AI');
});

test('the rows of Recently captured and Notes you found hard are where they will be before the fonts come', async ({ context, tabs }) => {
  const fonts = /\.woff2?$/;
  const places = async (tab: AppTab) => Object.values(await pairOf(tab)).map(({ height, rows, action }) => ({ height, rows, action }));
  const headingWidth = async ({ page }: AppTab) => (await page.getByRole('heading', { name: 'Notes you found hard' }).boundingBox())!.width;

  await context.route(fonts, (route) => route.abort());
  const without = await openHome(tabs, { notes: 5, hard: 3 });
  const before = await places(without);

  await context.unroute(fonts);
  const withFonts = await tabs.openApp('/');
  await expect(withFonts.page.getByRole('region', { name: 'Notes you found hard' })).toBeVisible({ timeout: 15_000 });
  // The heading's width tells which font it is in.
  await expect.poll(() => headingWidth(withFonts)).not.toBe(await headingWidth(without));
  await withFonts.page.evaluate(() => document.fonts.ready.then(() => undefined));

  expect(await places(withFonts)).toEqual(before);
});

test('Recently captured and Notes you found hard stay level in the wider font Linux shows them in until their own has loaded', async ({ tabs }) => {
  const tab = await openHome(tabs, { notes: 5, hard: 5 });
  // Verdana is as wide, where there is no DejaVu Sans.
  await tab.page.addStyleTag({ content: ":root { --font-heading: 'DejaVu Sans', Verdana; --font-body: 'DejaVu Sans', Verdana; }" });

  for (const width of [1136, 1200, 1280]) {
    await tab.page.setViewportSize({ width, height: 900 });
    const { recent, hard } = await pairOf(tab);
    const at = `at ${width} pixels wide`;
    expect.soft([hard.top, hard.bottom], at).toEqual([recent.top, recent.bottom]);
    expect.soft(hard.rows, at).toEqual(recent.rows);
    const heading = tab.page.getByRole('heading', { name: 'Notes you found hard' });
    expect.soft(await heading.evaluate((h2) => h2.scrollWidth <= h2.clientWidth), `the whole heading shows ${at}`).toBe(true);
  }
});

test("Home's other cards side by side are one height", async ({ tabs }) => {
  const tab = await openHome(tabs, { notes: 1, hard: 1 });

  for (const width of [1440, 1280]) {
    await tab.page.setViewportSize({ width, height: 900 });
    const [revision, week] = await Promise.all(
      ['Today’s revision', 'This week'].map((name) => tab.page.getByRole('region', { name }).boundingBox()),
    );
    expect.soft([week!.y, week!.height], `at ${width} pixels wide`).toEqual([revision!.y, revision!.height]);
  }
});

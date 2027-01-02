import type { Page } from '@playwright/test';

import { expect, test, type Tabs } from '../../storage/browser/fixtures';

const deck = 'Cellular respiration, photosynthesis and the biochemistry of energy transfer in eukaryotic organisms';

async function openCard(tabs: Tabs) {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('createDocument', { id: 'cells', userId: 'alice', contentType: 'deck', title: deck });
  await seed.write('createNote', 'alice', 'atp', { title: 'ATP', content: 'Stores energy in its phosphate bonds.', tags: [], topicId: 'cells' });
  await seed.close();
  const { page } = await tabs.openApp('/revision/session?notes=atp');
  await expect(card(page).getByText(deck)).toBeVisible();
  return page;
}

const card = (page: Page) => page.getByRole('article', { name: 'Note' });
const editButton = (page: Page) => card(page).getByRole('button', { name: 'Edit note' });

const box = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!;

for (const width of [1280, 390]) {
  test(`Edit sits beside More options, as large, and the buttons below fill the row, at ${width} px with a long deck name`, async ({ tabs }) => {
    const page = await openCard(tabs);
    await page.setViewportSize({ width, height: 800 });

    const besideMore = async () => {
      const more = await box(card(page).getByRole('button', { name: 'More options' }));
      expect(more).toMatchObject({ width: 40, height: 40 });
      expect(await box(editButton(page))).toEqual({ ...more, x: more.x - more.width });
    };
    const row = await box(card(page));

    await besideMore();
    expect(await box(page.getByRole('button', { name: /^Show answer/ }))).toMatchObject({ x: row.x, width: row.width });

    await page.getByRole('button', { name: /^Show answer/ }).click();
    await besideMore();
    const hard = await box(page.getByRole('button', { name: /^Hard/ }));
    const easy = await box(page.getByRole('button', { name: /^Easy/ }));
    expect([hard.x, easy.x + easy.width]).toEqual([row.x, row.x + row.width]);
  });
}

test('after the Edit note panel closes, Space shows the answer and never opens the panel again', async ({ tabs }) => {
  const page = await openCard(tabs);
  const panel = page.getByRole('dialog', { name: 'Edit note' });
  const editAndClose = async () => {
    await page.keyboard.press('e');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(editButton(page)).toBeFocused();
  };

  await editAndClose();
  await page.keyboard.press('Space');
  await expect(card(page).getByText('Stores energy in its phosphate bonds.')).toBeVisible();
  await expect(panel).toHaveCount(0);

  await editAndClose();
  await page.keyboard.press('Space');
  await page.keyboard.press('2');
  await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
});

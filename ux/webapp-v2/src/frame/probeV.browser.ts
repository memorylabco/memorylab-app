import { test } from '../storage/browser/fixtures';
const created = Date.parse('2026-01-01T09:00:00.000Z');
const base = { userId: 'alice', createdAt: created, updatedAt: created, _deleted: false };
const documents = () => [
  { ...base, id: 'cells', contentType: 'deck', title: 'Cell Biology' },
  ...Array.from({ length: 300 }, (_, i) => ({ ...base, id: `n${i + 1}`, contentType: 'note', title: i % 2 ? `Even ${i + 1}` : `Odd ${i + 1}`, content: `What note ${i + 1} says. `.repeat(i === 200 ? 2000 : 3), tags: [], topicId: 'cells', createdAt: created + i * 60_000 })),
];
for (const rate of [1, 6, 20])
test(`visits ${rate}`, async ({ context, tabs }) => {
  const seed = await tabs.openApp('/');
  await seed.holds();
  await seed.write('storePull', 'alice', documents() as never, { token: 'seeded' });
  await seed.close();
  const { page, holds } = await tabs.openApp('/decks/cells');
  await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate });
  await holds();
  const out: string[] = [];
  for (let n = 0; n < 40; n++) {
    await page.evaluate(async () => { window.scrollBy(0, 500); for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); });
    const c = await page.getByRole('main').getByRole('link', { name: 'Odd 201' }).count();
    out.push(await page.evaluate((c) => `${Math.round(performance.now())} y${Math.round(scrollY)}/${document.documentElement.scrollHeight} rows ${[...document.querySelectorAll('main a')].filter((a) => /^(Odd|Even)/.test(a.textContent!)).map((a) => a.textContent!.match(/\d+/)![0]).filter((_, i, all) => i === 0 || i === all.length - 1).join('-')} count ${c}`, c));
  }
  console.log(`== ${rate}\n` + out.join('\n'));
});

// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { afterAll, expect, it } from 'vitest';

const app = resolve(__dirname, '../..');
const outDir = mkdtempSync(join(tmpdir(), 'webapp-v2-build-'));

afterAll(() => rmSync(outDir, { recursive: true, force: true }));

function sourceMaps(dir: string) {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.map'))
    .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as { sources: string[] });
}

it('bundles one copy of drizzle-orm into the storage worker', async () => {
  await build({ root: app, logLevel: 'silent', build: { outDir, emptyOutDir: true, sourcemap: true } });

  const worker = sourceMaps(outDir).find((map) => map.sources.some((source) => source.endsWith('src/storage/worker.ts')));
  const marker = 'node_modules/drizzle-orm/';
  const copies = new Set(
    (worker?.sources ?? [])
      .filter((source) => source.includes(marker))
      .map((source) => source.slice(0, source.indexOf(marker) + marker.length)),
  );

  expect(worker).toBeDefined();
  expect([...copies]).toHaveLength(1);
}, 120_000);

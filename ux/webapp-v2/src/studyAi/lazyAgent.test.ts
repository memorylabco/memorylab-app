// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { afterAll, expect, it } from 'vitest';

const app = resolve(__dirname, '../..');
const outDir = mkdtempSync(join(tmpdir(), 'webapp-v2-lazy-'));

afterAll(() => rmSync(outDir, { recursive: true, force: true }));

type Chunk = { file: string; isEntry?: boolean; imports?: string[]; dynamicImports?: string[] };

it('loads the Study AI agent and LangChain only once the panel opens, never with the page', async () => {
  await build({ root: app, logLevel: 'silent', build: { outDir, emptyOutDir: true, sourcemap: true, manifest: true } });
  const manifest = JSON.parse(readFileSync(join(outDir, '.vite/manifest.json'), 'utf8')) as Record<string, Chunk>;
  // Rolldown's runtime chunk has no source map, and no sources.
  const sources = (chunk: Chunk) => {
    const map = join(outDir, `${chunk.file}.map`);
    return existsSync(map) ? (JSON.parse(readFileSync(map, 'utf8')) as { sources: string[] }).sources : [];
  };

  // Everything the page loads before any dynamic import: the entry and what it imports statically.
  const loaded = new Set<string>();
  const visit = (key: string) => {
    if (loaded.has(key)) return;
    loaded.add(key);
    for (const next of manifest[key]!.imports ?? []) visit(next);
  };
  visit('index.html');
  const atStart = [...loaded].flatMap((key) => sources(manifest[key]!));
  const agentChunk = Object.values(manifest).find((chunk) =>
    chunk.file.endsWith('.js') && sources(chunk).some((source) => source.endsWith('src/agent/agent.ts')),
  );

  expect(agentChunk, 'the agent is in no chunk').toBeDefined();
  expect(atStart.filter((source) => source.includes('@langchain/') || source.endsWith('src/agent/agent.ts'))).toEqual([]);
}, 180_000);

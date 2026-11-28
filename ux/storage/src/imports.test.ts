import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const shared = ['@memorylab/core', 'drizzle-orm', 'drizzle-orm/sqlite-core'];
// The tests run on better-sqlite3, which no app's code gets from here.
const testsAlso = ['better-sqlite3', 'drizzle-orm/better-sqlite3', 'vitest'];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : files(full);
    return /\.[cm]?[jt]sx?$/.test(entry.name) ? [full] : [];
  });
}

function imported(file: string) {
  const text = readFileSync(file, 'utf8');
  const specifiers = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
  return [...text.matchAll(specifiers)].map((match) => match[1]);
}

function allowed(file: string, specifier: string) {
  if (specifier.startsWith('.')) return true;
  if (shared.includes(specifier)) return true;
  const forTests = /\.test\.ts$/.test(file) || file.includes(`${path.sep}src${path.sep}test${path.sep}`);
  return forTests && (testsAlso.includes(specifier) || specifier.startsWith('node:'));
}

test('the package imports nothing but Drizzle’s SQLite core, @memorylab/core and its own modules', () => {
  const sources = [...files(path.join(root, 'src')), ...files(path.join(root, 'drizzle'))];
  const outside = sources.flatMap((file) =>
    imported(file)
      .filter((specifier) => !allowed(file, specifier))
      .map((specifier) => `${path.relative(root, file)} imports ${specifier}`),
  );

  expect(sources.length).toBeGreaterThan(0);
  expect(outside).toEqual([]);
});

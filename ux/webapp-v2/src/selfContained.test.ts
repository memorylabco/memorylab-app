import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const app = resolve(__dirname, '..');
const repo = resolve(app, '../..');
const allowedWorkspaces = new Set(['@memorylab/core', '@memorylab/storage', '@memorylab/agent']);

type PackageJson = {
  name?: string;
  workspaces?: string[];
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as PackageJson;
const appPackage = readJson(join(app, 'package.json'));
const declared = new Set([
  ...Object.keys(appPackage.dependencies ?? {}),
  ...Object.keys(appPackage.devDependencies ?? {}),
]);

const workspaceNames = new Set(
  (readJson(join(repo, 'package.json')).workspaces ?? [])
    .map((workspace) => join(repo, workspace, 'package.json'))
    .filter((file) => existsSync(file))
    .map((file) => readJson(file).name)
    .filter((name): name is string => Boolean(name) && name !== appPackage.name),
);

function sourceFiles(): string[] {
  const files = readdirSync(join(app, 'src'), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(tsx?|jsx?|mjs|css)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
  return [...files, join(app, 'vite.config.ts')];
}

function specifiers(source: string): string[] {
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
    /@import\s+(?:url\()?['"]([^'"]+)['"]/g,
  ];
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1]!));
}

function packageName(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
}

function problem(file: string, specifier: string): string | undefined {
  if (specifier.startsWith('.') || specifier.startsWith('/')) {
    const target = resolve(dirname(file), specifier);
    return target === app || target.startsWith(app + sep) ? undefined : 'reaches outside ux/webapp-v2';
  }
  if (specifier.startsWith('node:') || builtinModules.includes(specifier)) return undefined;
  const name = packageName(specifier);
  if (name.startsWith('@mui/')) return 'is Material UI';
  if (workspaceNames.has(name) && !allowedWorkspaces.has(name)) return 'is a workspace other than core, storage or agent';
  if (!declared.has(name)) return "isn't declared in ux/webapp-v2/package.json";
  return undefined;
}

describe('ux/webapp-v2 stays self-contained', () => {
  it('imports only what its package declares, never Material UI or a workspace but core, storage and agent', () => {
    const problems = sourceFiles().flatMap((file) =>
      specifiers(readFileSync(file, 'utf8')).flatMap((specifier) => {
        const reason = problem(file, specifier);
        return reason ? [`${relative(app, file)}: '${specifier}' ${reason}`] : [];
      }),
    );
    expect(problems).toEqual([]);
  });

  it('depends on no Material UI and no workspace but core, storage and agent', () => {
    const forbidden = [...declared].filter(
      (name) => name.startsWith('@mui/') || (workspaceNames.has(name) && !allowedWorkspaces.has(name)),
    );
    expect(forbidden).toEqual([]);
  });
});

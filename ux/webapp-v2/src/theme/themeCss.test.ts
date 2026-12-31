import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(__dirname, '..');
const themeCss = readFileSync(join(__dirname, 'theme.css'), 'utf8');

function filesUnder(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && pattern.test(entry.name) && !entry.name.includes('.test.'))
    .map((entry) => join(entry.parentPath, entry.name));
}

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`theme.css has no ${selector} rule`);
  return css.slice(start, css.indexOf('}', start));
}

function declaredNames(body: string): Set<string> {
  return new Set([...body.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]!));
}

const light = declaredNames(ruleBody(themeCss, ':root'));
const dark = declaredNames(ruleBody(themeCss, ":root[data-theme='dark']"));
// Base UI sets these on its own parts while they're open.
const setByBaseUi = [
  '--anchor-width',
  '--anchor-height',
  '--available-width',
  '--available-height',
  '--transform-origin',
  '--toast-index',
  '--toast-offset-y',
  '--toast-swipe-movement-x',
  '--toast-swipe-movement-y',
];
// Screens set these from what they measure.
const setByScreens = ['--actions-height', '--note-held-height'];
const defined = new Set([...light, ...declaredNames(themeCss), ...setByBaseUi, ...setByScreens]);

describe('the theme', () => {
  it('gives every colour and shadow a dark value', () => {
    const modal = [...light].filter((name) => name.startsWith('--color-') || name.startsWith('--shadow-'));
    expect(modal.length).toBeGreaterThan(0);
    expect(modal.filter((name) => !dark.has(name))).toEqual([]);
  });

  it('defines nothing for dark that light lacks', () => {
    expect([...dark].filter((name) => !light.has(name))).toEqual([]);
  });

  it('defines every variable the stylesheets use', () => {
    const missing = filesUnder(src, /\.css$/).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/var\((--[\w-]+)/g)]
        .map((match) => match[1]!)
        .filter((name) => !defined.has(name))
        .map((name) => `${relative(src, file)}: ${name}`),
    );
    expect(missing).toEqual([]);
  });

  it('keeps colours out of everything but the theme', () => {
    const literal = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\(/i;
    const offenders = filesUnder(src, /\.(css|tsx?)$/)
      .filter((file) => file !== join(__dirname, 'theme.css'))
      .flatMap((file) =>
        readFileSync(file, 'utf8')
          .split('\n')
          .map((line, index) => ({ line, index }))
          .filter(({ line }) => literal.test(line))
          .map(({ line, index }) => `${relative(src, file)}:${index + 1}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });
});

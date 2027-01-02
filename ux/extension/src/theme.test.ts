import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeSystemColorScheme } from 'webapp-v2/src/test/colorScheme';

const runThemeScript = () => new Function(readFileSync(join(__dirname, '../public/theme.js'), 'utf8'))();
const shownTheme = () => document.documentElement.dataset.theme;

beforeEach(() => {
  delete document.documentElement.dataset.theme;
});

describe("the panel's theme", () => {
  it.each(['light', 'dark'] as const)('is %s when the system is', (system) => {
    fakeSystemColorScheme(system);

    runThemeScript();

    expect(shownTheme()).toBe(system);
  });

  it('follows the system while the panel is open', () => {
    const system = fakeSystemColorScheme('light');
    runThemeScript();

    system.set('dark');

    expect(shownTheme()).toBe('dark');
  });
});

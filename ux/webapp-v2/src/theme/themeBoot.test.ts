import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeSystemColorScheme } from '../test/colorScheme';

const indexHtml = readFileSync(join(__dirname, '../../index.html'), 'utf8');

// The script in index.html's head, which runs before the first paint and before the app's own code.
function runBootScript() {
  const head = new DOMParser().parseFromString(indexHtml, 'text/html').head;
  const scripts = [...head.querySelectorAll('script:not([src]):not([type="module"])')];
  expect(scripts).toHaveLength(1);
  new Function(scripts[0]!.textContent!)();
}

const shownTheme = () => document.documentElement.dataset.theme;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('the theme on first paint', () => {
  it.each([
    { stored: null, system: 'light', shown: 'light' },
    { stored: null, system: 'dark', shown: 'dark' },
    { stored: 'system', system: 'dark', shown: 'dark' },
    { stored: 'light', system: 'dark', shown: 'light' },
    { stored: 'dark', system: 'light', shown: 'dark' },
    { stored: 'nonsense', system: 'dark', shown: 'dark' },
  ] as const)('shows $shown when the choice is $stored and the system is $system', ({ stored, system, shown }) => {
    fakeSystemColorScheme(system);
    if (stored) localStorage.setItem('memorylab-theme', stored);

    runBootScript();

    expect(shownTheme()).toBe(shown);
  });

  it('follows the system when storage cannot be read', () => {
    fakeSystemColorScheme('dark');
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    try {
      runBootScript();
    } finally {
      Storage.prototype.getItem = getItem;
    }

    expect(shownTheme()).toBe('dark');
  });

  it('comes before every stylesheet and script in the head', () => {
    const head = new DOMParser().parseFromString(indexHtml, 'text/html').head;
    const first = head.querySelector('script, link[rel="stylesheet"], style');
    expect(first?.matches('script:not([src]):not([type="module"])')).toBe(true);
  });
});

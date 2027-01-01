import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { expect, test } from 'vitest';

const file = (path: string) => new URL(`../../dist${path}/index.html`, import.meta.url);
const page = (path: string) => new JSDOM(readFileSync(file(path), 'utf8')).window.document;

test('the home page’s footer links to the support page', () => {
  const link = [...page('').querySelectorAll('footer a')].find((el) => el.textContent === 'Support');
  expect(link?.getAttribute('href')).toBe('/support');
  expect(page('/support').querySelector('h1')?.textContent).toBe('Get help with Memory Lab');
});

test('the support page shows the address to email, as a link', () => {
  const link = page('/support').querySelector<HTMLAnchorElement>('main a[href^="mailto:"]');
  expect(link?.textContent).toBe('info@memorylab.co');
  expect(link?.href).toMatch(/^mailto:info@memorylab\.co(\?|$)/);
});

test.each(['/docs', '/delete-account', '/privacy-policy', '/terms-of-use'])(
  'the support page links to %s, which opens',
  (path) => {
    expect(page('/support').querySelector(`main a[href="${path}"]`)).not.toBeNull();
    expect(existsSync(file(path))).toBe(true);
  },
);

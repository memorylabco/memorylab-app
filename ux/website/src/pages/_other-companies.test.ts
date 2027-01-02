import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { expect, test } from 'vitest';

const DIST = fileURLToPath(new URL('../../dist', import.meta.url));
const SITE = 'https://www.memorylab.co';

const pages = readdirSync(DIST, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.html'));

/** The other sites a page contacts as it opens, before anyone presses anything. */
const contacted = (file: string) => {
  const doc = new JSDOM(readFileSync(`${DIST}/${file}`, 'utf8'), { url: SITE }).window.document;
  const loaded = [
    ...[...doc.querySelectorAll('script[src], img[src], iframe[src], video[src], source[src]')].map((el) => el.getAttribute('src')!),
    ...[...doc.querySelectorAll('link:not([rel=canonical])')].map((el) => el.getAttribute('href')!),
    ...[...doc.querySelectorAll('[style], style')].flatMap((el) =>
      [...(el.getAttribute('style') ?? el.textContent!).matchAll(/url\(["']?([^"')]+)/g)].map((match) => match[1]),
    ),
  ];
  return [...new Set(loaded.map((address) => new URL(address, SITE).origin))].filter((origin) => origin !== SITE);
};

test.each(pages)('opening %s contacts no other company but Google, for its fonts', (file) => {
  expect(contacted(file).filter((origin) => origin !== 'https://fonts.googleapis.com')).toEqual([]);
});

import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { expect, test } from 'vitest';

const page = (path: string) =>
  new JSDOM(readFileSync(new URL(`../../dist${path}/index.html`, import.meta.url), 'utf8')).window.document;

const mainLinks = (doc: Document) => [...doc.querySelectorAll<HTMLAnchorElement>('main a')];

test('the privacy policy links to the page on deleting an account', () => {
  const link = mainLinks(page('/privacy-policy')).find((el) => /delete your account/i.test(el.textContent!));
  expect(link?.getAttribute('href')).toBe('/delete-account');
  expect(page('/delete-account').querySelector('h1')?.textContent).toBe('Delete your Memory Lab account');
});

test('someone who can’t sign in can email to have their account deleted', () => {
  const addresses = mainLinks(page('/delete-account')).map((el) => el.href);
  expect(addresses).toContainEqual(expect.stringMatching(/^mailto:info@memorylab\.co(\?|$)/));
});

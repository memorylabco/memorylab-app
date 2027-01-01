import { JSDOM } from 'jsdom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const footer = async (guestAccounts: 'on' | 'off') => {
  vi.stubEnv('PUBLIC_GUEST_ACCOUNTS', guestAccounts);
  const { default: DocsFooter } = await import('./DocsFooter.jsx');
  const doc = new JSDOM(renderToStaticMarkup(createElement(DocsFooter))).window.document;
  doc.querySelectorAll('style').forEach((el) => el.remove());
  return { buttons: [...doc.querySelectorAll('button')].map((el) => el.textContent), text: doc.body.textContent };
};

test('the foot of a docs page offers a guest account while there are guest accounts', async () => {
  const { buttons, text } = await footer('on');
  expect(buttons).toEqual(['Get memory lab free', 'Try as a guest']);
  expect(text).toContain('Start for free — no account needed.');
});

test('the foot of a docs page offers only an account of your own once there are no guest accounts', async () => {
  const { buttons, text } = await footer('off');
  expect(buttons).toEqual(['Get memory lab free']);
  expect(text).toContain('Start for free.');
});

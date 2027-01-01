import { JSDOM } from 'jsdom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import Footer from './Footer.jsx';

test('the footer under the docs and policies links to the support page', () => {
  const doc = new JSDOM(renderToStaticMarkup(createElement(Footer))).window.document;
  const link = [...doc.querySelectorAll('a')].find((el) => el.lastChild?.textContent === 'Support');
  expect(link?.getAttribute('href')).toBe('/support');
});

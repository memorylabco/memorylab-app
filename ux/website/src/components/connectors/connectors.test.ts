import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setUpCopy, setUpTabs } from './behaviour';

const ADDRESS = 'https://sync.memorylab.co/api/mcp';

const page = () =>
  new JSDOM(readFileSync(new URL('../../../dist/connectors/index.html', import.meta.url), 'utf8')).window.document;

const copyButton = (doc: Document) =>
  [...doc.querySelectorAll('button')].find((el) => el.textContent?.trim() === 'Copy address')!;

const tab = (doc: Document, name: string) =>
  [...doc.querySelectorAll<HTMLElement>('[role=tab]')].find((el) => el.textContent?.trim() === name)!;

const shown = (doc: Document) =>
  [...doc.querySelectorAll<HTMLElement>('[role=tabpanel]')]
    .filter((el) => !el.hidden)
    .map((el) => doc.getElementById(el.getAttribute('aria-labelledby')!)?.textContent?.trim());

const press = (el: HTMLElement, key: string) =>
  el.dispatchEvent(new el.ownerDocument.defaultView!.KeyboardEvent('keydown', { key, bubbles: true }));

test('choosing the ChatGPT tab shows only its steps, and Claude brings its own back', () => {
  const doc = page();
  setUpTabs(doc);
  tab(doc, 'ChatGPT').click();
  expect(shown(doc)).toEqual(['ChatGPT']);
  expect(tab(doc, 'ChatGPT').getAttribute('aria-selected')).toBe('true');
  expect(tab(doc, 'Claude').getAttribute('aria-selected')).toBe('false');
  tab(doc, 'Claude').click();
  expect(shown(doc)).toEqual(['Claude']);
});

test('the arrow keys move to the other tab and show its steps', () => {
  const doc = page();
  setUpTabs(doc);
  tab(doc, 'Claude').focus();
  press(tab(doc, 'Claude'), 'ArrowRight');
  expect(shown(doc)).toEqual(['ChatGPT']);
  expect(doc.activeElement).toBe(tab(doc, 'ChatGPT'));
  press(tab(doc, 'ChatGPT'), 'ArrowRight');
  expect(shown(doc)).toEqual(['Claude']);
  press(tab(doc, 'Claude'), 'ArrowLeft');
  expect(shown(doc)).toEqual(['ChatGPT']);
});

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => void vi.useRealTimers());

test('the copy button copies the address and says so for two seconds', async () => {
  const doc = page();
  const copied: string[] = [];
  setUpCopy(doc, { writeText: async (text) => void copied.push(text) });
  const button = copyButton(doc);
  button.click();
  await vi.advanceTimersByTimeAsync(0);
  expect(copied).toEqual([ADDRESS]);
  expect(button.textContent?.trim()).toBe('Copied');
  await vi.advanceTimersByTimeAsync(2000);
  expect(button.textContent?.trim()).toBe('Copy address');
});

test('when the browser refuses to copy, the address is selected instead', async () => {
  const doc = page();
  setUpCopy(doc, { writeText: async () => { throw new Error('denied'); } });
  const button = copyButton(doc);
  button.click();
  await vi.advanceTimersByTimeAsync(0);
  const input = doc.querySelector<HTMLInputElement>('main input')!;
  expect(input.value.slice(input.selectionStart!, input.selectionEnd!)).toBe(ADDRESS);
  expect(button.textContent?.trim()).toBe('Copy address');
});

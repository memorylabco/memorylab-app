import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { typedText, watchTyping } from './typedText';

let stop = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  stop = watchTyping();
});

afterEach(() => {
  stop();
  document.body.replaceChildren();
  vi.useRealTimers();
});

function type(html: string, text: string) {
  document.body.insertAdjacentHTML('beforeend', html);
  const field = document.body.lastElementChild!;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.value = text;
  else field.textContent = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return field;
}

test('text in a field that keeps no draft would be lost, however long ago it was typed, until the field is emptied or goes', () => {
  const field = type('<input>', 'Latin') as HTMLInputElement;
  vi.advanceTimersByTime(60 * 60_000);
  expect(typedText()).toBe('lost');

  field.value = '';
  expect(typedText()).toBe('kept');

  field.value = 'Latin';
  field.remove();
  expect(typedText()).toBe('kept');
});

test('text kept as a draft is only in the way while it is being typed', () => {
  type('<div contenteditable data-drafted></div>', 'Krebs cycle');
  expect(typedText()).toBe('interrupted');

  vi.advanceTimersByTime(10_000);

  expect(typedText()).toBe('kept');
});

test('a box ticked and a field nobody typed in lose nothing', () => {
  document.body.innerHTML = '<input value="Filled in by the app">';
  type('<input type="checkbox">', 'on');

  expect(typedText()).toBe('kept');
});

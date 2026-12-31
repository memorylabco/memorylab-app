import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { savedText, typedText, watchTyping } from './typedText';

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

test('text in a field that keeps no draft would be lost, however long ago it was typed, until the field is emptied', () => {
  const field = type('<input>', 'Latin') as HTMLInputElement;
  vi.advanceTimersByTime(60 * 60_000);
  expect(typedText()).toBe('lost');

  field.value = '';
  expect(typedText()).toBe('kept');
});

test('text whose field has gone would still be lost, as a screen can hold it, until storage has it', () => {
  type('<input>', ' Latin ').remove();
  expect(typedText()).toBe('lost');

  savedText(['uid-1', { id: 'deck-1', title: 'Latin verbs' }]);
  expect(typedText()).toBe('lost');

  savedText(['uid-1', { id: 'deck-1', title: 'Latin' }]);
  expect(typedText()).toBe('kept');
});

test('text changed since it was saved would be lost', () => {
  const field = type('<input>', 'Latin') as HTMLInputElement;
  field.value = 'Latin verbs';

  savedText([{ title: 'Latin' }]);

  expect(typedText()).toBe('lost');
});

test('what a search box held is no loss once the box has gone', () => {
  const field = type('<input type="search">', 'krebs');
  expect(typedText()).toBe('lost');

  field.remove();

  expect(typedText()).toBe('kept');
});

test('text kept as a draft is only in the way while it is being typed', () => {
  type('<div contenteditable data-note-text></div>', 'Krebs cycle');
  expect(typedText()).toBe('interrupted');

  vi.advanceTimersByTime(10_000);

  expect(typedText()).toBe('kept');
});

test('a box ticked and a field nobody typed in lose nothing', () => {
  document.body.innerHTML = '<input value="Filled in by the app">';
  type('<input type="checkbox">', 'on');

  expect(typedText()).toBe('kept');
});

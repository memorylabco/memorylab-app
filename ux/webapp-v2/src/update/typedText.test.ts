import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { onTypedText, typedText, useUnsavedText, watchTyping } from './typedText';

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
  return typeInto(document.body.lastElementChild!, text);
}

function typeInto(field: Element, text: string) {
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

test('is told of typing only once the app has taken what was typed, or a redraw then could undo it', () => {
  const order: string[] = [];
  const stopListening = onTypedText(() => order.push(`told, ${typedText()}`));
  const field = type('<input>', '');
  vi.runAllTimers();
  order.length = 0;
  field.addEventListener('input', () => order.push('taken'));

  typeInto(field, 'K');
  vi.runAllTimers();

  expect(order).toEqual(['taken', 'told, lost']);
  stopListening();
});

test('text goes with its field, unless a screen says it holds it', () => {
  type('<input>', 'Latin').remove();
  expect(typedText()).toBe('kept');

  const { rerender, unmount } = renderHook(({ holds }) => useUnsavedText(holds), { initialProps: { holds: true } });
  expect(typedText()).toBe('lost');
  rerender({ holds: false });
  expect(typedText()).toBe('kept');
  rerender({ holds: true });
  unmount();
  expect(typedText()).toBe('kept');
});

test('removed fields and editors cost nothing as someone goes on typing', () => {
  const read = vi.fn(() => 'Krebs cycle');
  for (let n = 0; n < 1000; n++) {
    const note = type('<div contenteditable data-kept-text></div>', 'Krebs cycle');
    const field = type('<textarea></textarea>', 'Latin');
    for (const gone of [note, field]) {
      gone.remove();
      Object.defineProperty(gone, 'textContent', { get: read });
      Object.defineProperty(gone, 'value', { get: read });
    }
  }

  type('<input>', 'Greek');
  typedText();

  expect(read).not.toHaveBeenCalled();
});

test('text kept as a draft is only in the way while it is being typed', () => {
  type('<div contenteditable data-kept-text></div>', 'Krebs cycle');
  expect(typedText()).toBe('interrupted');

  vi.advanceTimersByTime(10_000);

  expect(typedText()).toBe('kept');
});

test('a box ticked and a field nobody typed in lose nothing', () => {
  document.body.innerHTML = '<input value="Filled in by the app">';
  type('<input type="checkbox">', 'on');

  expect(typedText()).toBe('kept');
});

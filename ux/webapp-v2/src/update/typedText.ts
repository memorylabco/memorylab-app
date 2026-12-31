type Field = { typedAt: number };

const fields = new Map<Element, Field>();
// Long enough to have stopped typing, as keys pressed while the page reloads go nowhere.
const typingMs = 10_000;

const notText = new Set(['button', 'checkbox', 'color', 'radio', 'range', 'submit']);

function onInput({ target }: Event) {
  for (const field of fields.keys()) if (!field.isConnected) fields.delete(field);
  if (!(target instanceof Element) || (target instanceof HTMLInputElement && notText.has(target.type))) return;
  fields.set(target, { typedAt: Date.now() });
}

export function watchTyping() {
  document.addEventListener('input', onInput, true);
  return () => document.removeEventListener('input', onInput, true);
}

const textOf = (field: Element) =>
  field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : (field.textContent ?? '');

/**
 * What a reload now would do to the text typed on this page: `lost` where a field that keeps no draft holds some,
 * `interrupted` where only kept text is being typed, and `kept` otherwise.
 */
export function typedText(): 'kept' | 'interrupted' | 'lost' {
  let typing = false;
  for (const [field, { typedAt }] of fields) {
    if (!field.isConnected || !textOf(field).trim()) continue;
    if (!field.closest('[data-drafted]')) return 'lost';
    typing ||= Date.now() - typedAt < typingMs;
  }
  return typing ? 'interrupted' : 'kept';
}

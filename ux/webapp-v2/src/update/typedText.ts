/**
 * What a reload now would do to the text typed on this page: `note-lost` where a note's or page's text is kept nowhere,
 * `lost` where text typed elsewhere isn't saved, `interrupted` where a note is being typed in, and `kept` otherwise.
 */
export type TypedText = 'kept' | 'interrupted' | 'lost' | 'note-lost';

// Fields that have gone stay here, as a screen can hold what was typed in one and show it again.
const fields = new Map<Element, { typedAt: number; note: boolean }>();
const unkeptNotes = new Set<string>();
const listeners = new Set<() => void>();
// Long enough to have stopped typing, as keys pressed while the page reloads go nowhere.
const typingMs = 10_000;
// Shorter text could match part of an id by chance.
const matchesWithin = 12;

const notText = new Set(['button', 'checkbox', 'color', 'radio', 'range', 'submit']);

const tell = () => {
  for (const listener of listeners) listener();
};

const textOf = (field: Element) =>
  (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : (field.textContent ?? '')).trim();

function onInput({ target }: Event) {
  if (!(target instanceof Element) || (target instanceof HTMLInputElement && notText.has(target.type))) return;
  fields.set(target, { typedAt: Date.now(), note: target.closest('[data-note-text]') !== null });
  tell();
}

export function watchTyping() {
  document.addEventListener('input', onInput, true);
  return () => {
    document.removeEventListener('input', onInput, true);
    fields.clear();
  };
}

export function onTypedText(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Says whether a reload would bring back the text a note's or page's editor holds. */
export function noteTextKept(editor: string, kept: boolean) {
  if (kept) unkeptNotes.delete(editor);
  else unkeptNotes.add(editor);
  tell();
}

function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value.trim()];
  if (value && typeof value === 'object') return Object.values(value).flatMap(stringsIn);
  return [];
}

/** Forgets the fields whose text is in a write storage has applied, given its arguments. */
export function savedText(args: unknown[]) {
  if (fields.size === 0) return;
  const saved = stringsIn(args);
  for (const [field, { note }] of fields) {
    const text = textOf(field);
    if (!note && saved.some((one) => one === text || (text.length >= matchesWithin && one.includes(text)))) fields.delete(field);
  }
  tell();
}

const isSearch = (field: Element) => field instanceof HTMLInputElement && (field.type === 'search' || field.role === 'combobox');

export function typedText(): TypedText {
  if (unkeptNotes.size > 0) return 'note-lost';
  let typing = false;
  for (const [field, { typedAt, note }] of fields) {
    const gone = !field.isConnected;
    if (!textOf(field) || (gone && (note || isSearch(field)))) continue;
    if (!note) return 'lost';
    typing ||= Date.now() - typedAt < typingMs;
  }
  return typing ? 'interrupted' : 'kept';
}

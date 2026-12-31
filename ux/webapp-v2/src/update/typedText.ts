import { useEffect } from 'react';

/**
 * What a reload now would do to the text typed on this page: `note-lost` where a note's or page's text is kept nowhere,
 * `lost` where text elsewhere isn't saved, `interrupted` where a note is being typed in, and `kept` otherwise.
 */
export type TypedText = 'kept' | 'interrupted' | 'lost' | 'note-lost';

// The fields on the page that someone typed in, leaving out notes' and pages', which keep drafts.
const fields = new Set<Element>();
const holders = new Set<symbol>();
const unkeptNotes = new Set<string>();
const listeners = new Set<() => void>();
let noteTypedAt = 0;
// Long enough to have stopped typing, as keys pressed while the page reloads go nowhere.
const typingMs = 10_000;

const notText = new Set(['button', 'checkbox', 'color', 'radio', 'range', 'submit']);

const tell = () => {
  for (const listener of listeners) listener();
};

const forgetRemoved = () => {
  for (const field of fields) if (!field.isConnected) fields.delete(field);
};

function onInput({ target }: Event) {
  forgetRemoved();
  if (!(target instanceof Element) || (target instanceof HTMLInputElement && notText.has(target.type))) return;
  if (target.closest('[data-note-text]')) noteTypedAt = Date.now();
  else fields.add(target);
  tell();
}

export function watchTyping() {
  document.addEventListener('input', onInput, true);
  return () => {
    document.removeEventListener('input', onInput, true);
    fields.clear();
    noteTypedAt = 0;
  };
}

export function onTypedText(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Says that a screen holds text a reload would lose. A screen must say so for text it keeps once its field has gone,
 * as only the fields on the page are watched.
 */
export function useUnsavedText(holds: boolean) {
  useEffect(() => {
    if (!holds) return;
    const holder = Symbol();
    holders.add(holder);
    tell();
    return () => {
      holders.delete(holder);
      tell();
    };
  }, [holds]);
}

/** Says whether a reload would bring back the text a note's or page's editor holds. */
export function noteTextKept(editor: string, kept: boolean) {
  if (kept) unkeptNotes.delete(editor);
  else unkeptNotes.add(editor);
  tell();
}

const holdsText = (field: Element) =>
  (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : (field.textContent ?? '')).trim() !== '';

export function typedText(): TypedText {
  forgetRemoved();
  if (unkeptNotes.size > 0) return 'note-lost';
  if (holders.size > 0 || [...fields].some(holdsText)) return 'lost';
  return Date.now() - noteTypedAt < typingMs ? 'interrupted' : 'kept';
}

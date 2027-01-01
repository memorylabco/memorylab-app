import { useEffect } from 'react';

/**
 * What a reload now would do to the text typed on this page: `note-lost` where this browser refused to keep text it keeps,
 * `lost` where text elsewhere isn't saved, `interrupted` where text it keeps is being typed, and `kept` otherwise.
 */
export type TypedText = 'kept' | 'interrupted' | 'lost' | 'note-lost';

// The fields on the page that someone typed in, leaving out those marked `data-kept-text`, whose text a reload brings back.
const fields = new Set<Element>();
const holders = new Set<symbol>();
const unkept = new Set<string>();
const listeners = new Set<() => void>();
let keptTypedAt = 0;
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
  if (target.closest('[data-kept-text]')) keptTypedAt = Date.now();
  else fields.add(target);
  // Told during the event, React could redraw a field with its old text before reading the new.
  setTimeout(tell);
}

export function watchTyping() {
  document.addEventListener('input', onInput, true);
  return () => {
    document.removeEventListener('input', onInput, true);
    fields.clear();
    keptTypedAt = 0;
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

/** Says whether a reload would bring back the text of an editor or form marked `data-kept-text`. */
export function textKept(id: string, kept: boolean) {
  if (kept) unkept.delete(id);
  else unkept.add(id);
  tell();
}

const holdsText = (field: Element) =>
  (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : (field.textContent ?? '')).trim() !== '';

export function typedText(): TypedText {
  forgetRemoved();
  if (unkept.size > 0) return 'note-lost';
  if (holders.size > 0 || [...fields].some(holdsText)) return 'lost';
  return Date.now() - keptTypedAt < typingMs ? 'interrupted' : 'kept';
}

/** Whether a reload would lose text a screen says it holds, or typed in a field inside what the selector matches. */
export function losesTextIn(selector: string) {
  forgetRemoved();
  return holders.size > 0 || [...fields].some((field) => holdsText(field) && field.closest(selector) !== null);
}

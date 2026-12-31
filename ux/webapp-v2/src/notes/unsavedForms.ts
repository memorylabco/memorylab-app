import { hasLeft } from '../account/left';
import { textKept } from '../update/typedText';
import { attempt, client, isOpen, locks, openElsewhere, tab } from './drafts';

/**
 * What a form that saves only when asked holds, kept in localStorage until it is saved or discarded. A form left by a
 * tab since closed or reloaded opens in the next one, and a tab still open keeps its own.
 */
type Kept = { value: unknown; at: number; client?: string };

export type FormName = 'card' | 'extracted-notes';

const prefix = 'memorylab-form/';
export { prefix as formPrefix };

const formKey = (userId: string, documentId: string, form: FormName) =>
  `${prefix}${encodeURIComponent(userId)}/${encodeURIComponent(documentId)}/${form}/`;

const keysOf = (start: string) =>
  (attempt(() => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))) ?? []).filter(
    (key): key is string => key?.startsWith(start) ?? false,
  );

const read = (key: string) => attempt(() => JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null) ?? undefined;

// The forms this tab last had no room to store.
const unstored = new Map<string, unknown>();

// The closed tab's form that each of this tab's came from, until this tab has stored its own copy.
const sources = new Map<string, string>();

const remove = (key: string) => attempt(() => localStorage.removeItem(key));

function dropSource(key: string) {
  const source = sources.get(key);
  if (source) remove(source);
  sources.delete(key);
}

export function keepForm(userId: string, documentId: string, form: FormName, value: unknown) {
  if (hasLeft(userId)) return;
  const key = formKey(userId, documentId, form) + tab;
  const kept: Kept = { value, at: Date.now(), client };
  const stored = attempt(() => {
    localStorage.setItem(key, JSON.stringify(kept));
    return true;
  });
  if (!stored) {
    unstored.set(key, value);
    textKept(key, false);
    return;
  }
  unstored.delete(key);
  textKept(key, true);
  dropSource(key);
}

export function forgetForm(userId: string, documentId: string, form: FormName) {
  const key = formKey(userId, documentId, form) + tab;
  unstored.delete(key);
  textKept(key, true);
  remove(key);
  dropSource(key);
}

/** Forgets every form of a user's, in every tab. Signing out must call it, so they don't outlive the account here. */
export function clearForms(userId: string) {
  const start = `${prefix}${encodeURIComponent(userId)}/`;
  for (const key of keysOf(start)) remove(key);
  clearUnstored(userId);
}

/** Forgets the forms of a user's that this tab had no room to store. */
export function clearUnstored(userId: string) {
  const start = `${prefix}${encodeURIComponent(userId)}/`;
  for (const key of [...unstored.keys()]) {
    if (!key.startsWith(start)) continue;
    unstored.delete(key);
    textKept(key, true);
  }
}

/** What each tab's forms of a user's hold, whether or not it is anything to save. */
export async function keptForms(userId: string): Promise<{ documentId: string; form: FormName; value: unknown; elsewhere: boolean }[]> {
  const isElsewhere = await openElsewhere();
  const start = `${prefix}${encodeURIComponent(userId)}/`;
  const here = [...unstored].filter(([key]) => key.startsWith(start)).map(([key, value]) => ({ key, value, client }));
  const kept = keysOf(start)
    .filter((key) => !unstored.has(key))
    .flatMap((key) => {
      const form = read(key);
      return form ? [{ key, value: form.value, client: form.client }] : [];
    });
  return [...kept, ...here].map(({ key, value, client }) => {
    const [documentId, form, owner] = key.slice(start.length).split('/') as [string, FormName, string];
    return { documentId: decodeURIComponent(documentId), form, value, elsewhere: isElsewhere(owner, client) };
  });
}

/** What this tab last kept of a form, or else the newest a closed tab left, which becomes this tab's. */
export async function takeForm(userId: string, documentId: string, form: FormName): Promise<unknown> {
  const start = formKey(userId, documentId, form);
  const others = keysOf(start).filter((key) => key !== start + tab);
  const held = others.length > 0 ? (await locks?.query())?.held : undefined;
  const own = unstored.get(start + tab) ?? read(start + tab)?.value;
  if (own || !held) return own;
  const left = others
    .map((key) => ({ key, kept: read(key) }))
    .filter(({ key, kept }) => kept && !isOpen(held, key.slice(start.length), kept.client))
    .sort((a, b) => b.kept!.at - a.kept!.at)[0];
  if (!left) return undefined;
  sources.set(start + tab, left.key);
  keepForm(userId, documentId, form, left.kept!.value);
  return left.kept!.value;
}

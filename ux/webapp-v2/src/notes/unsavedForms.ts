import { attempt, client, isOpen, locks, tab } from './drafts';

/**
 * What a form that saves only when asked holds, kept in localStorage until it is saved or discarded. A form left by a
 * tab since closed or reloaded opens in the next one, and a tab still open keeps its own.
 */
type Kept = { value: unknown; at: number; client?: string };

export type FormName = 'card';

const prefix = 'memorylab-form/';

const formKey = (userId: string, documentId: string, form: FormName) =>
  `${prefix}${encodeURIComponent(userId)}/${encodeURIComponent(documentId)}/${form}/`;

const keysOf = (start: string) =>
  (attempt(() => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))) ?? []).filter(
    (key): key is string => key?.startsWith(start) ?? false,
  );

const read = (key: string) => attempt(() => JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null) ?? undefined;

const remove = (key: string) => attempt(() => localStorage.removeItem(key));

export function keepForm(userId: string, documentId: string, form: FormName, value: unknown) {
  const kept: Kept = { value, at: Date.now(), client };
  attempt(() => localStorage.setItem(formKey(userId, documentId, form) + tab, JSON.stringify(kept)));
}

export function forgetForm(userId: string, documentId: string, form: FormName) {
  remove(formKey(userId, documentId, form) + tab);
}

/** Forgets every form of a user's, in every tab. Signing out must call it, so they don't outlive the account here. */
export function clearForms(userId: string) {
  for (const key of keysOf(`${prefix}${encodeURIComponent(userId)}/`)) remove(key);
}

/** What this tab last kept of a form, or else the newest a closed tab left, which becomes this tab's. */
export async function takeForm(userId: string, documentId: string, form: FormName): Promise<unknown> {
  const start = formKey(userId, documentId, form);
  const others = keysOf(start).filter((key) => key !== start + tab);
  const held = others.length > 0 ? (await locks?.query())?.held : undefined;
  const own = read(start + tab);
  if (own || !held) return own?.value;
  const left = others
    .map((key) => ({ key, kept: read(key) }))
    .filter(({ key, kept }) => kept && !isOpen(held, key.slice(start.length), kept.client))
    .sort((a, b) => b.kept!.at - a.kept!.at)[0];
  if (!left) return undefined;
  keepForm(userId, documentId, form, left.kept!.value);
  if (read(start + tab)) remove(left.key);
  return left.kept!.value;
}

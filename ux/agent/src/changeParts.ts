import type { ContentDocument } from '@memorylab/core';

import type { Message, OperationAction } from './types';
import { textEdits, type Edit } from './textEdits';

/** One thing a change does that its line doesn't say, for the user to read before they apply it. */
export type ChangePart =
  | { kind: 'text'; label: string; markdown: string; old?: true }
  | { kind: 'edits'; label: string; edits: Edit[] }
  | { kind: 'notes'; label: string; notes: { title: string; rest: string }[] };

type Listed = { title: string; deckTitle?: string; stays?: boolean };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const textPart = (label: string, markdown: string, old?: true): ChangePart[] =>
  markdown.trim() ? [{ kind: 'text', label, markdown, ...(old ? { old } : {}) }] : [];

function notesPart(label: string, list: unknown): ChangePart[] {
  if (!Array.isArray(list)) return [];
  const rest = ({ deckTitle, stays }: Listed) =>
    deckTitle !== undefined ? ` ${stays ? 'already in' : 'from'} ${deckTitle}` : stays ? ' stays as it is' : '';
  return [{ kind: 'notes', label, notes: (list as Listed[]).map((note) => ({ title: note.title || 'Untitled', rest: rest(note) })) }];
}

/**
 * Everything a change does that its line doesn't say. `note` is the note it changes as that is now, which can have been
 * edited since Study AI proposed the change.
 */
export function changeParts(action: OperationAction, note?: Partial<ContentDocument>): ChangePart[] {
  const { payload = {} } = action;
  const before = note ? text(note.content) : text(action.before?.content);
  switch (action.type) {
    case 'create_note':
      return textPart('Text', text(payload.content));
    case 'update_note': {
      if (payload.content === undefined) return [];
      const after = text(payload.content);
      const edits = before.trim() ? textEdits(before, after) : null;
      if (edits) return [{ kind: 'edits', label: 'Changes to its text', edits }];
      return [...textPart('New text', after), ...textPart('Text it replaces', before, true)];
    }
    case 'delete_note':
      return textPart('Text it deletes', before, true);
    case 'move_note':
      return notesPart('Notes to move', payload.list);
    case 'bulk_update_notes':
      return notesPart('Notes to change', payload.list);
    default:
      return [];
  }
}

const AROUND = 60;

/** An edit as it is shown, where `cut` stands for unchanged text left out. */
export type ShownEdit = Edit | { kind: 'cut'; text: '…' };

/** Unchanged text cut to the words beside a change, or null when it is short enough to show whole. */
function around(edits: Edit[], at: number): ShownEdit[] | null {
  const { text } = edits[at]!;
  if (text.length <= AROUND * 3) return null;
  const start = at === 0 ? '' : text.slice(0, AROUND).replace(/\S*$/, '');
  const end = at === edits.length - 1 ? '' : text.slice(-AROUND).replace(/^\S*/, '');
  return [{ kind: 'same', text: start }, { kind: 'cut', text: '…' }, { kind: 'same', text: end }];
}

/** Whether any unchanged text is long enough to be cut. */
export const isCut = (edits: Edit[]) => edits.some((edit, at) => edit.kind === 'same' && around(edits, at) !== null);

/** The edits as they are shown: unchanged text cut unless `all` is to show, and a line break on its own made visible. */
export function wordsShown(edits: Edit[], all: boolean): ShownEdit[] {
  return edits.flatMap((edit, at): ShownEdit[] => {
    if (edit.kind === 'same') return (all ? null : around(edits, at)) ?? [edit];
    return [/^\s*\n\s*$/.test(edit.text) ? { ...edit, text: `↵${edit.text}` } : edit];
  });
}

type Result = Extract<Message, { role: 'operation-result' }>;

/** The history, with each turn's reviewed changes gathered into one entry that ends at `last`, the index of its last message. */
export function turnsOf(history: Message[]) {
  const shown: ({ message: Exclude<Message, Result>; last: number } | { results: Result[]; last: number })[] = [];
  history.forEach((message, index) => {
    const previous = shown.at(-1);
    if (message.role !== 'operation-result') shown.push({ message, last: index });
    else if (previous && 'results' in previous && previous.last === index - 1 && message.index > 0) {
      previous.results.push(message);
      previous.last = index;
    } else shown.push({ results: [message], last: index });
  });
  return shown;
}

/** How far Undo of an applied turn has got. `kept` counts the notes it left, as they were edited since. */
export type UndoState = { status: 'ready' } | { status: 'undoing' } | { status: 'undone'; kept: number } | { status: 'failed' };

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export const changesToReview = (n: number) => `${count(n, 'change')} to review`;
export const applyLabel = (n: number) => `Apply ${count(n, 'change')}`;

/** What became of one turn's reviewed changes, in words, and those that were made. */
export function outcomeOf(results: Result[], undo?: UndoState) {
  const failed = results.some((result) => result.failed);
  const made = results.filter((result) => result.approved && !result.unchanged && !failed);
  const unmade = results.filter((result) => result.approved && result.unchanged).length;
  const notes: string[] = [];
  if (failed) notes.push('Study AI couldn’t save these changes. Nothing was changed.');
  else if (unmade > 0) notes.push(`${count(unmade, 'change')} ${unmade === 1 ? 'wasn’t' : 'weren’t'} made.`);

  let heading = `${count(made.length, 'change')} applied`;
  let state: 'applied' | 'failed' | 'cancelled' | 'undone' = 'applied';
  if (failed || (made.length === 0 && unmade > 0)) [heading, state] = ['Changes not applied', 'failed'];
  else if (made.length === 0) [heading, state] = ['Changes cancelled', 'cancelled'];
  else if (undo?.status === 'undone') {
    [heading, state] = ['Changes undone', 'undone'];
    if (undo.kept > 0) {
      const one = undo.kept === 1;
      notes.push(`${count(undo.kept, 'item')} changed since, so Undo left ${one ? 'that change' : 'those changes'} as ${one ? 'it is' : 'they are'}.`);
    }
  }
  return { heading, state, notes, made: made.flatMap((result) => result.plan.actions) };
}

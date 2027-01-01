import type { OperationAction } from './types';
import { wordsRemoved } from './textEdits';

export type ChangeIcon = 'add' | 'edit' | 'move' | 'tag' | 'archive' | 'delete';

/** One change as a card shows it: `lead`, then `name` in bold, then `tail`, with `detail` under it. */
export type ChangeLine = { icon: ChangeIcon; lead: string; name: string; tail?: string; detail?: string };

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
const hashtags = (value: unknown) => list(value).map((tag) => `#${tag}`).join(', ');
const notes = (count: unknown, label: string) =>
  typeof count === 'number' ? `${count} note${count === 1 ? '' : 's'}` : label;

const removing = (count: number) => (count > 0 ? `, removing ${count} word${count === 1 ? '' : 's'}` : '');

/** Whether a change leaves its note's title alone, as it does once the user has put the title back. */
export const keepsTitle = (payload: Record<string, unknown>) =>
  payload.title === undefined || (payload.title === (payload.noteTitle ?? '') && payload.renamedEarlier !== true);

const noteChanges = ({ payload = {}, before = {} }: OperationAction) =>
  [
    keepsTitle(payload) ? '' : `Rename to “${text(payload.title)}”`,
    payload.content !== undefined && text(payload.content) !== text(before.content)
      ? `Change its text${removing(wordsRemoved(text(before.content), text(payload.content)))}`
      : '',
    list(payload.addTags).length ? `Add ${hashtags(payload.addTags)}` : '',
    list(payload.removeTags).length ? `Remove ${hashtags(payload.removeTags)}` : '',
  ].filter(Boolean);

/** Whether the user's edits have put a change back as its note is. */
export const changesNothing = (action: OperationAction) => action.type === 'update_note' && noteChanges(action).length === 0;

/** How the review card shows each write tool's change; the agent is offered only the write tools named here. */
export const changeLines: Record<string, (action: OperationAction) => ChangeLine> = {
  create_note: ({ payload = {} }) => ({
    icon: 'add',
    lead: 'Create note ',
    name: text(payload.title),
    tail: payload.deckTitle ? ` in ${text(payload.deckTitle)}` : ', not in a deck',
    detail: hashtags(payload.tags) || undefined,
  }),
  update_note: (action) => ({ icon: 'edit', lead: 'Edit ', name: action.label, detail: noteChanges(action).join(' · ') || 'Nothing to change' }),
  move_note: ({ label, payload = {} }) => ({
    icon: 'move',
    lead: 'Move ',
    name: notes(payload.count, label),
    tail: ` to ${text(payload.deckTitle)}`,
    detail: typeof payload.count === 'number' ? text(payload.notes) || undefined : undefined,
  }),
  bulk_update_notes: ({ label, payload = {} }) => {
    const changes = [
      list(payload.addTags).length ? `add ${hashtags(payload.addTags)}` : '',
      list(payload.removeTags).length ? `remove ${hashtags(payload.removeTags)}` : '',
      payload.isArchived === true ? 'archive' : payload.isArchived === false ? 'unarchive' : '',
    ].filter(Boolean);
    return {
      icon: 'tag',
      lead: 'Change ',
      name: notes(payload.count, label),
      tail: changes.length ? `: ${changes.join(', ')}` : undefined,
      detail: typeof payload.count === 'number' ? text(payload.notes) || undefined : undefined,
    };
  },
  archive_note: ({ label, payload = {} }) => ({
    icon: 'archive',
    lead: 'Archive ',
    name: label,
    detail: payload.stays ? 'Already archived' : undefined,
  }),
  delete_note: ({ label }) => ({ icon: 'delete', lead: 'Delete ', name: label }),
  create_topic: ({ payload = {} }) => ({ icon: 'add', lead: 'Create topic ', name: text(payload.title) }),
  create_deck: ({ payload = {} }) => ({
    icon: 'add',
    lead: 'Create deck ',
    name: text(payload.title),
    tail: payload.topicTitle ? ` in ${text(payload.topicTitle)}` : undefined,
    detail: text(payload.description) || undefined,
  }),
};

/** The change as one line of plain text, as a checkbox names it. */
export function changeText(action: OperationAction): string {
  const line = changeLines[action.type]?.(action);
  return line ? `${line.lead}${line.name}${line.tail ?? ''}` : action.label;
}

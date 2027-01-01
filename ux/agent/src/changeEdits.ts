import { changesNothing, keepsTitle } from './changeLines';
import type { OperationAction, OperationPlan } from './types';

/** A note's title and text as the user edits them in a proposed change. */
export type ChangeDraft = { title: string; content: string };

export const proposedDraft = ({ payload = {} }: OperationAction): ChangeDraft => ({
  title: String(payload.title ?? payload.noteTitle ?? ''),
  content: String(payload.content ?? ''),
});

/** Which of a change's fields the user can edit before applying it. */
export const editableFields = ({ type, payload = {} }: OperationAction) => ({
  title: type === 'create_note' || (type === 'update_note' && (payload.title !== undefined || payload.content !== undefined)),
  content: type === 'create_note' || (type === 'update_note' && payload.content !== undefined),
});

/** The change with the user's edits, which leave a note's title alone unless the change or the user renames it. */
export function editedChange(action: OperationAction, draft: ChangeDraft | undefined): OperationAction {
  if (!draft) return action;
  if (action.type === 'create_note') return { ...action, label: draft.title, payload: { ...action.payload, ...draft } };
  const renames = action.payload?.title !== undefined || draft.title !== proposedDraft(action).title;
  return {
    ...action,
    payload: {
      ...action.payload,
      ...(renames ? { title: draft.title } : {}),
      ...(editableFields(action).content ? { content: draft.content } : {}),
    },
  };
}

/**
 * Follows a turn's changes in order, giving each new title the one it would replace, which an earlier change may have
 * given the note if it is `applied`.
 */
export function followTitles() {
  const titles = new Map<unknown, unknown>();
  return (action: OperationAction, applied: boolean): OperationAction => {
    if (action.type !== 'update_note' || !action.payload) return action;
    const { id } = action.payload;
    const payload = titles.has(id) ? { ...action.payload, titleBefore: titles.get(id) } : action.payload;
    if (applied && !keepsTitle(payload)) titles.set(id, payload.title);
    return { ...action, payload };
  };
}

/** Each of a turn's changes as the user has edited it, and those of them that Apply would make. */
export function chosenChanges(plans: OperationPlan[], ticked: (at: number) => boolean, drafts: Record<number, ChangeDraft>) {
  const follow = followTitles();
  return plans.map((plan, at) => {
    const actions = plan.actions.map((action) => follow(editedChange(action, drafts[at]), ticked(at)));
    return { actions, chosen: ticked(at) && !actions.every(changesNothing) ? actions : [] };
  });
}

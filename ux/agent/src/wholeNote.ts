import { AIMessage, HumanMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';

import type { AgentContext } from './context';
import { ownDocument } from './context';
import { losesText } from './textEdits';
import type { MessageAttachment, OperationPlan } from './types';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Every text the thread has given the model, or the model has written, that could be the whole of a note. */
function textsKnown(messages: BaseMessage[]): Set<string> {
  const known = new Set<string>();
  const addFrom = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(addFrom);
    else if (value && typeof value === 'object') {
      const { content, results, editedByUser, cut } = value as Record<string, unknown>;
      if (typeof content === 'string' && !cut) known.add(content);
      addFrom(results);
      addFrom(editedByUser);
    }
  };
  for (const message of messages) {
    if (message instanceof AIMessage) for (const call of message.tool_calls ?? []) addFrom(call.args);
    if (message instanceof HumanMessage) addFrom((message.additional_kwargs?.attachments ?? message.additional_kwargs?.mentions) as MessageAttachment[] | undefined);
    if (message instanceof ToolMessage) {
      try {
        addFrom(JSON.parse(text(message.content)));
      } catch {
        // An answer in words gives no note's text.
      }
    }
  }
  return known;
}

/**
 * Why new text for the whole of a note can't be put to the user, if it loses some of a note that the thread never gave
 * the model whole, as the review would show it. The model can't have meant to change what it hasn't read.
 */
export function losesUnread(messages: BaseMessage[], args: Record<string, unknown>, plan: OperationPlan): string | undefined {
  const [action] = plan.actions;
  // Words the model names to take out are found in the note, and nothing else goes.
  if (args.content === undefined) return undefined;
  if (action?.type !== 'update_note' || action.payload?.content === undefined) return undefined;
  const before = text(action.before?.content);
  if (!losesText(before, text(action.payload.content)) || textsKnown(messages).has(before)) return undefined;
  const id = text(action.payload.id);
  return (
    "Nothing was put to the user: this new text leaves out some of the note, and you haven't read the whole note as it is now. " +
    `To change some of its words, call update_note with replace, and to add to it, with add. To rewrite it, call get_notes_by_id with noteId="${id}", then update_note with its whole text and only the change the user asked for.`
  );
}

/** Why an approved change of a note's text can't be made, if the text is no longer what its review showed. */
export async function editedSince(context: AgentContext, plan: OperationPlan): Promise<string | undefined> {
  const [action] = plan.actions;
  if (action?.type !== 'update_note' || action.payload?.content === undefined) return undefined;
  const note = await ownDocument(context, String(action.payload.id), 'note');
  if (!note || text(note.content) === text(action.before?.content)) return undefined;
  return "Nothing was changed: the note's text was edited after this was proposed, and this would have undone that. Read the note again with get_notes_by_id before proposing it again.";
}

import type { AgentContext } from '../context';
import { draftNote } from './draft';
import { askUser, startQuiz } from './interaction';
import { readTools } from './read';
import { relatedNotesTool } from './relatedNotes';
import { writeTools } from './write';

export type { AgentTool } from './define';

/** Every tool the model is offered, in the order it is offered them. */
export function agentTools(context: AgentContext) {
  return [...readTools(context), relatedNotesTool(context), askUser, ...writeTools(context), startQuiz];
}

/** The tools the model is offered for drafting notes, none of which change the user's content. */
export function draftingTools(context: AgentContext, drafted: (id: string) => boolean) {
  const reads = readTools(context);
  return [...['get_decks', 'get_tags'].map((name) => reads.find((tool) => tool.name === name)!), draftNote(context, drafted)];
}

/** The tools that change the user's content, which wait for the user to approve each call. */
export const WRITE_TOOLS = new Set([
  'create_note',
  'update_note',
  'move_note',
  'bulk_update_notes',
  'archive_note',
  'delete_note',
  'create_topic',
  'create_deck',
]);

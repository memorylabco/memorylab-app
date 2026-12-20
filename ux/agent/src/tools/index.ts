import type { AgentContext } from '../context';
import { askUser, startQuiz } from './interaction';
import { readTools } from './read';
import { relatedNotesTool } from './relatedNotes';
import { writeTools } from './write';

export type { AgentTool } from './define';

/** Every tool the model is offered, in the order it is offered them. */
export function agentTools(context: AgentContext) {
  return [...readTools(context), relatedNotesTool(context), askUser, ...writeTools(context), startQuiz];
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

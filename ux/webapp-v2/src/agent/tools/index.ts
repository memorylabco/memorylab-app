import type { AgentContext } from '../context';
import { askUser, startQuiz } from './interaction';
import { readTools } from './read';
import { relatedNotesTool } from './relatedNotes';

export type { AgentTool } from './define';

/** Every tool the model is offered, in the order it is offered them. */
export function agentTools(context: AgentContext) {
  return [...readTools(context), relatedNotesTool(context), askUser, startQuiz];
}

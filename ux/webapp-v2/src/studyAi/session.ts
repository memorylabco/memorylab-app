import { createStudyAgent, type AgentStorage } from '@memorylab/agent';
import { aiClient, threadTitle } from '@memorylab/agent/ai';
import { changeLines } from '@memorylab/agent/changeLines';

import type { AuthorisedFetch } from '../auth/authorisedFetch';

export type SessionOptions = { storage: AgentStorage; userId: string; api: AuthorisedFetch };

/** The Study AI for the signed-in user, loaded only once the panel opens: LangChain is most of the app's JavaScript. */
export function startSession({ storage, userId, api }: SessionOptions) {
  const ai = aiClient(api);
  // A change the model proposed with no card for it could not be reviewed.
  const agent = createStudyAgent({ storage, userId: () => userId, ai, api }, { writes: Object.keys(changeLines) });
  return { agent, title: (message: string) => threadTitle(ai, message) };
}

export type Session = ReturnType<typeof startSession>;

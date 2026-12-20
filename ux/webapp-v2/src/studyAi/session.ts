import { createStudyAgent, type AgentStorage } from '@memorylab/agent';
import { aiClient, threadTitle } from '@memorylab/agent/ai';

import { authorisedFetch } from '../auth/authorisedFetch';
import { changeLines } from './changeLines';

export type SessionOptions = { storage: AgentStorage; userId: string; baseUrl: string; idToken(forceRefresh?: boolean): Promise<string> };

/** The Study AI for the signed-in user, loaded only once the panel opens: LangChain is most of the app's JavaScript. */
export function startSession({ storage, userId, baseUrl, idToken }: SessionOptions) {
  const ai = aiClient(authorisedFetch(baseUrl, idToken));
  // A change the model proposed with no card for it could not be reviewed.
  const agent = createStudyAgent({ storage, userId: () => userId, ai }, { writes: Object.keys(changeLines) });
  return { agent, title: (message: string) => threadTitle(ai, message) };
}

export type Session = ReturnType<typeof startSession>;

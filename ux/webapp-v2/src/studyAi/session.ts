import { createStudyAgent } from '../agent/agent';
import { aiClient, threadTitle } from '../agent/ai';
import type { AgentStorage } from '../agent/context';

export type SessionOptions = { storage: AgentStorage; userId: string; baseUrl: string; idToken(forceRefresh?: boolean): Promise<string> };

/** The Study AI for the signed-in user, loaded only once the panel opens: LangChain is most of the app's JavaScript. */
export function startSession({ storage, userId, baseUrl, idToken }: SessionOptions) {
  const ai = aiClient({ baseUrl, idToken });
  // Changes it proposes need a review card, which this panel doesn't show yet.
  const agent = createStudyAgent({ storage, userId: () => userId, ai }, { writes: false });
  return { agent, title: (message: string) => threadTitle(ai, message) };
}

export type Session = ReturnType<typeof startSession>;

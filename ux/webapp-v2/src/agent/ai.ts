export type ToolCall = { id: string; name: string; arguments: string };

/** A tool the model may call; `parameters` is its JSON Schema, as a string. */
export type ToolDefinition = { name: string; description: string; parameters: string };

export type AiMessage = { role: string; content?: string; toolCallId?: string; toolCalls?: ToolCall[] };

export type Completion = { messages: AiMessage[]; tools?: ToolDefinition[]; preset?: string };

export type Ai = {
  complete(options: Completion, signal?: AbortSignal): Promise<string>;
  /** Streams the reply's text to `onToken`, and returns it with any tool calls the model made instead. */
  stream(
    options: Completion,
    onToken: (token: string) => void,
    signal?: AbortSignal,
  ): Promise<{ content: string; toolCalls: ToolCall[] | null }>;
};

export type AiOptions = {
  /** The content API's address, ending in `/api`. */
  baseUrl: string;
  idToken(forceRefresh?: boolean): Promise<string>;
};

/** Calls the content API's completion endpoints as the signed-in user. */
export function aiClient({ baseUrl, idToken }: AiOptions): Ai {
  async function post(path: string, options: Completion, signal?: AbortSignal) {
    const body = JSON.stringify({ messages: options.messages, tools: options.tools, preset: options.preset });
    const send = async (token: string) =>
      fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-USER-AUTH': token },
        body,
        signal,
      });
    let response = await send(await idToken());
    if (response.status === 401) response = await send(await idToken(true));
    if (!response.ok) {
      const error = await response.text().catch(() => '');
      throw new Error(`${path} failed: ${error || response.statusText}`);
    }
    return response;
  }

  return {
    async complete(options, signal) {
      const response = await post('/ai/completion', options, signal);
      const data = (await response.json()) as { text?: string };
      return data.text ?? '';
    },

    async stream(options, onToken, signal) {
      const response = await post('/ai/completion/stream', options, signal);
      const reader = response.body?.getReader();
      if (!reader) throw new Error('The reply has no body to read');

      const decoder = new TextDecoder();
      let content = '';
      let toolCalls: ToolCall[] | null = null;
      let buffer = '';
      let finished = false;
      try {
        for (;;) {
          signal?.throwIfAborted();
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          // An event can be cut across two chunks.
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            // One chunk can hold several events, and a token's listener can stop the run.
            signal?.throwIfAborted();
            if (!line.startsWith('data: ')) continue;
            const data = line.slice(6);
            if (data === '[DONE]') {
              finished = true;
              continue;
            }
            const parsed = JSON.parse(data) as string | { __tool_calls?: ToolCall[] };
            if (typeof parsed === 'object' && parsed?.__tool_calls) {
              toolCalls = parsed.__tool_calls;
            } else if (typeof parsed === 'string') {
              content += parsed;
              onToken(parsed);
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
      // The endpoint ends a reply that failed part-way without [DONE], still with status 200.
      if (!finished) throw new Error('The reply ended before it was finished');
      return { content, toolCalls };
    },
  };
}

/** A short title for a new thread, from its first message. */
export async function threadTitle(ai: Ai, message: string): Promise<string> {
  const text = message.trim();
  if (!text) return 'New Thread';
  try {
    const title = (
      await ai.complete({
        messages: [
          {
            role: 'user',
            content: `Generate a concise title (max 50 characters) for the following message. Return ONLY the title, nothing else:\n\n${text}`,
          },
        ],
        preset: 'thread-title',
      })
    ).trim();
    if (title && title.length <= 80) return title;
    return text.length > 77 ? `${text.slice(0, 77)}...` : text;
  } catch {
    return text.length > 50 ? `${text.slice(0, 47)}...` : text;
  }
}

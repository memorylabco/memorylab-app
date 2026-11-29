/**
 * Server-side model adapter for text generation
 * Uses RTK Query API endpoints with proper auth handling
 */

// Import will be resolved at runtime from the consuming app
let storeInstance: any = null;
let apiInstance: any = null;
let baseUrlInstance: string | null = null;
let refreshTokenFn: (() => Promise<string>) | null = null;

/**
 * Initialize the server adapter with the Redux store and RTK Query API instance
 * Must be called before using generateText or generateThreadTitle
 */
export function initializeServerAdapter(store: any, api: any, baseUrl?: string, refreshToken?: () => Promise<string>) {
    storeInstance = store;
    apiInstance = api;
    if (baseUrl) {
        baseUrlInstance = baseUrl;
    }
    if (refreshToken) {
        refreshTokenFn = refreshToken;
    }
}

/**
 * Generate embeddings for an array of texts using the backend /ai/embed endpoint.
 * Uses the same auth token + 401 retry pattern as generateTextStream.
 *
 * @param texts - Array of text strings to embed
 * @returns Promise resolving to an array of embedding vectors (number[][])
 */
export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
    if (!baseUrlInstance) {
        throw new Error('Server adapter not initialized with baseUrl. Call initializeServerAdapter(store, api, baseUrl).');
    }

    if (!texts || texts.length === 0) return [];

    const body = JSON.stringify({ texts });

    const doFetch = (token: string) => fetch(`${baseUrlInstance}/ai/embed`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-USER-AUTH': token,
        },
        body,
    });

    let response = await doFetch(getAuthToken());

    // Retry on 401 with refreshed token
    if (response.status === 401 && refreshTokenFn) {
        const freshToken = await refreshToken();
        response = await doFetch(freshToken);
    }

    if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        throw new Error(`Embed API error ${response.status}: ${errorBody}`);
    }

    const data = await response.json();
    return data.vectors as number[][];
}


/**
 * Get the store instance, throwing if not initialized
 */
function getStore() {
    if (!storeInstance) {
        throw new Error('Server adapter not initialized. Call initializeServerAdapter(store, api) first.');
    }
    return storeInstance;
}

/**
 * Get the API instance, throwing if not initialized
 */
function getApi() {
    if (!apiInstance) {
        throw new Error('Server adapter not initialized. Call initializeServerAdapter(store, api) first.');
    }
    return apiInstance;
}

/**
 * Get the current auth token from Redux store or localStorage
 */
function getAuthToken(): string {
    const store = getStore();
    const token = store.getState().auth?.token || localStorage.getItem('token');
    if (!token) {
        throw new Error('Authentication required');
    }
    return token;
}

/**
 * Refresh the auth token using the provided refresh function
 */
async function refreshToken(): Promise<string> {
    if (!refreshTokenFn) {
        throw new Error('Token refresh not available');
    }
    return refreshTokenFn();
}

export interface ToolDefinition {
    name: string;
    description: string;
    parameters: string; // JSON Schema as string
}

export interface ToolCall {
    id: string;
    name: string;
    arguments: string; // JSON string
}

export interface ToolsMessage {
    role: string;
    content?: string;
    toolCallId?: string;
    toolCalls?: ToolCall[];
}

export interface CompletionOptions {
    messages: ToolsMessage[];
    tools?: ToolDefinition[];
    preset?: string;
    customInstruction?: string;
    attachedContext?: Record<string, string>;
}

/**
 * Generate text using server-side LLM via direct fetch (bypasses RTK Query).
 * Same auth pattern as generateEmbeddings. Use this when the RTK Query store
 * is mocked (e.g. in eval tests) and generateText would return empty results.
 *
 * @param options - Messages array plus optional preset/customInstruction/attachedContext
 * @returns Promise resolving to the generated text
 */
export async function generateTextDirect(options: CompletionOptions): Promise<string> {
    if (!baseUrlInstance) {
        throw new Error('Server adapter not initialized with baseUrl.');
    }

    const body = JSON.stringify({
        messages: options.messages,
        preset: options.preset,
        customInstruction: options.customInstruction,
        attachedContext: options.attachedContext,
    });

    const doFetch = (token: string) => fetch(`${baseUrlInstance}/ai/completion`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-USER-AUTH': token,
        },
        body,
    });

    let response = await doFetch(getAuthToken());

    if (response.status === 401 && refreshTokenFn) {
        const freshToken = await refreshToken();
        response = await doFetch(freshToken);
    }

    if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        throw new Error(`Text generation failed: ${errorBody || response.statusText}`);
    }

    const data = await response.json();
    return (data.text as string) ?? '';
}

/**
 * Generate text using server-side LLM via RTK Query
 *
 * @param options - Messages array (chat history) plus optional preset/customInstruction/attachedContext
 * @returns Promise resolving to the generated text
 * @throws Error if the request fails or user is not authenticated
 */
export async function generateText(options: CompletionOptions): Promise<string> {
    const store = getStore();
    const api = getApi();

    try {
        const result = await store.dispatch(
            api.endpoints.generateCompletion.initiate({
                messages: options.messages,
                preset: options.preset,
                customInstruction: options.customInstruction,
                attachedContext: options.attachedContext,
            })
        ).unwrap();

        return result.text;
    } catch (error: any) {
        if (error.status === 401) {
            throw new Error('Authentication required for server-side text generation');
        }
        throw new Error(`Server text generation failed: ${error.data?.error || error.message || 'Unknown error'}`);
    }
}

/**
 * Generate AI writing assistance using the "writing-assistant" preset.
 * Shared by every editor that offers a "/" co-writer (InlineEditor, DocEditor).
 *
 * @param options - context/selectedText (optional) plus the user's prompt
 * @returns { success, content } on success, or { success: false, reason } on failure
 */
export async function generateWritingAssistance({ context, selectedText, userPrompt }: {
    context?: string;
    selectedText?: string;
    userPrompt: string;
}): Promise<{ success: boolean; content?: string; reason?: string }> {
    try {
        const parts = [
            context && `Context:\n${context}`,
            selectedText && `Selected text:\n${selectedText}`,
            `Request: ${userPrompt}`,
        ].filter(Boolean);
        const text = await generateText({
            messages: [{ role: 'user', content: parts.join('\n\n') }],
            preset: 'writing-assistant',
        });
        return { success: true, content: text };
    } catch (error: any) {
        return { success: false, reason: error.message || 'Failed to generate content' };
    }
}

/**
 * Stream text generation using server-side LLM via SSE.
 * Optionally passes tool definitions so the model can call tools.
 *
 * Text tokens arrive as SSE `data: "token"` events.
 * When tools are used and the model decides to call one, the final SSE event
 * before [DONE] is a JSON object: `data: {"__tool_calls": [...]}`.
 *
 * @param options - Messages, optional tools, preset, customInstruction, and attachedContext
 * @param onToken - Callback invoked for each streamed text token
 * @param signal - Optional AbortSignal for cancellation
 * @returns Promise resolving to { content, toolCalls } — toolCalls is null when no tool was called
 */
export async function generateTextStream(
    options: CompletionOptions,
    onToken: (token: string) => void,
    signal?: AbortSignal
): Promise<{ content: string; toolCalls: ToolCall[] | null }> {
    if (!baseUrlInstance) {
        throw new Error('Server adapter not initialized with baseUrl. Call initializeServerAdapter(store, api, baseUrl).');
    }

    const body = JSON.stringify({
        messages: options.messages,
        tools: options.tools,
        preset: options.preset,
        customInstruction: options.customInstruction,
        attachedContext: options.attachedContext,
    });

    const doFetch = (token: string) => fetch(`${baseUrlInstance}/ai/completion/stream`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-USER-AUTH': token,
        },
        body,
        signal,
    });

    let response = await doFetch(getAuthToken());

    if (response.status === 401 && refreshTokenFn) {
        const freshToken = await refreshToken();
        response = await doFetch(freshToken);
    }

    if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        throw new Error(`Streaming text generation failed: ${errorBody || response.statusText}`);
    }

    const reader = response.body?.getReader();
    if (!reader) {
        throw new Error('Response body is not readable');
    }

    const decoder = new TextDecoder();
    let accumulated = '';
    let toolCalls: ToolCall[] | null = null;
    let buffer = '';

    try {
        while (true) {
            if (signal?.aborted) break;
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
                if (line.startsWith('data: ')) {
                    const data = line.slice(6);
                    if (data === '[DONE]') continue;
                    const parsed = JSON.parse(data);
                    if (typeof parsed === 'object' && parsed !== null && parsed.__tool_calls) {
                        toolCalls = parsed.__tool_calls as ToolCall[];
                    } else {
                        accumulated += parsed as string;
                        try {
                            onToken(parsed as string);
                        } catch {
                            // Stream may be closed (e.g. LangGraph stream lifecycle); keep accumulating
                        }
                    }
                }
            }
        }
    } finally {
        reader.releaseLock();
    }

    return { content: accumulated, toolCalls };
}

/**
 * Generate a concise thread title using server-side AI via RTK Query
 * Uses the "thread-title" preset for server-controlled generation parameters
 *
 * @param message - The user's message to generate a title for
 * @returns Promise resolving to the generated title
 */
export async function generateThreadTitle(message: string): Promise<string> {
    try {
        const text = await generateText({
            messages: [{ role: "user", content: `Generate a concise title (max 50 characters) for the following message. Return ONLY the title, nothing else:\n\n${message}` }],
            preset: "thread-title",
        });

        const title = text.trim();

        if (!title || title.length > 80) {
            return message.length > 77 ? message.substring(0, 77) + '...' : message;
        }

        return title;
    } catch (error: any) {
        console.error('Failed to generate thread title:', error);
        return message.length > 50 ? message.substring(0, 47) + '...' : message;
    }
}

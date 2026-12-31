import type { Ai } from '@memorylab/agent/ai';

export type WritingRequest = { context: string; selected: string; request: string };

/** The quick action whose answer goes in as a bulleted list. */
export const MAKE_A_LIST = 'Make a list';

export const quickActions = [
  { label: 'Simplify', request: 'Simplify this, keeping what it means.' },
  { label: MAKE_A_LIST, request: 'Turn this into a list, one item per line.' },
  { label: 'Fix grammar', request: 'Fix the grammar and spelling.' },
  { label: 'Expand', request: 'Expand on this with a sentence or two more.' },
];

/** Asks the content API's writing-assistant preset, as v1's co-writer does, for a drop-in replacement for the selected text. */
export async function askWritingAssistant(ai: Ai, { context, selected, request }: WritingRequest, signal: AbortSignal) {
  const content = `Context:\n${context}\n\nSelected text:\n${selected}\n\nRequest: ${request}`;
  return (await ai.complete({ messages: [{ role: 'user', content }], preset: 'writing-assistant' }, signal)).trim();
}

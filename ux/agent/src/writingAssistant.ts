import type { Around } from '@memorylab/core/rewrite';

import type { Ai } from './ai';

/** What to do with the selected text, and the text around it where it is part of a sentence. */
export type WritingRequest = { context: string; selected: string; request: string; around: Around | null };

/** The quick action whose answer goes in as a bulleted list. */
export const MAKE_A_LIST = 'Make a list';

const makeAList = 'Turn this into a list, one item per line.';
const expand = 'Expand on this with a sentence or two more.';

export const quickActions = [
  { label: 'Simplify', request: 'Simplify this, keeping what it means.' },
  { label: MAKE_A_LIST, request: makeAList },
  { label: 'Fix grammar', request: 'Fix the grammar and spelling.' },
  { label: 'Expand', request: expand },
];

const listOfPart = `The selected text is part of a sentence. List only what the selected text itself says, in its own words, and nothing from the text around it. If it names one thing, reply with that one item.`;

const fitting = ({ before, after }: Around) => `The selected text is part of a sentence. Your reply takes its place, at [gap]:
${before}[gap]${after}

Reply with only the words that go in the gap:
- The sentence must read correctly from the words before the gap, through your reply, into the words after it.
- The words before and after the gap stay as they are, so say nothing that they, or the title, already say.
- Keep its part of speech: a noun stays a noun, with no verb added, and a verb stays a verb.
- Don't add a clause or a sentence, unless the request asks for one. Start with a capital or a small letter as the selected text does, and end with a punctuation mark only if it does.`;

// The model can end its words with the mark that already follows them.
function withoutDoubledMark(answer: string, after: string) {
  if (/^[.!?…]/.test(after)) return answer.replace(/[.,;:]+$/, '');
  return /^[,;:]/.test(after) ? answer.replace(/[,;:]+$/, '') : answer;
}

/** Asks the content API's writing-assistant preset for a drop-in replacement for the selected text. */
export async function askWritingAssistant(ai: Ai, { context, selected, request, around }: WritingRequest, signal: AbortSignal) {
  const asked = around && request === expand ? 'Expand on this by adding a few words that describe it, six at most.' : request;
  const fit = around && (request === makeAList ? listOfPart : fitting(around));
  const content = [`Context:\n${context}`, `Selected text:\n${selected}`, `Request: ${asked}`, ...(fit ? [fit] : [])].join('\n\n');
  const answer = (await ai.complete({ messages: [{ role: 'user', content }], preset: 'writing-assistant' }, signal)).trim();
  return around ? withoutDoubledMark(answer, around.after) : answer;
}

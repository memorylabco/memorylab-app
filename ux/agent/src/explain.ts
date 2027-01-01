import type { Message } from './types';

export const LEVELS = ['Simpler', 'Standard', 'Deeper'] as const;

export type Level = (typeof LEVELS)[number];

/** What asks for a passage to be explained again at each level. */
export const EXPLAIN_AGAIN: Record<Level, string> = {
  Simpler: 'Explain it again more simply, for someone new to it.',
  Standard: 'Explain it again at a standard level.',
  Deeper: 'Explain it again in more depth.',
};

/** A passage, and the title of what it was selected in. */
export type Passage = { quote: string; source: string };

export const explainPassage = ({ quote, source }: Passage) => `Explain this passage from “${source}”:\n\n“${quote}”`;

const PASSAGE = /^Explain this passage from “(.*?)”:\n\n“([\s\S]*)”$/;

function passageIn(message: string): Passage | undefined {
  const [, source, quote] = PASSAGE.exec(message) ?? [];
  return source !== undefined && quote !== undefined ? { source, quote } : undefined;
}

/** What a conversation started with this message is named without asking the model, if it asks for a passage to be explained. */
export function explanationName(message: string): string | undefined {
  const passage = passageIn(message);
  if (!passage) return undefined;
  const words = passage.quote.trim().split(/\s+/);
  return `Explain: ${words.slice(0, 4).join(' ')}${words.length > 4 ? '…' : ''}`;
}

/** The passage a conversation started by explaining, the document it was read from, if any, and the level last asked for. */
export function explainedIn(messages: Message[]): (Passage & { sourceId?: string; level: Level }) | null {
  const asked = messages.filter((message) => message.role === 'user');
  const passage = passageIn(asked[0]?.content ?? '');
  if (!passage) return null;
  const level = asked.map(({ content }) => LEVELS.find((each) => EXPLAIN_AGAIN[each] === content)).findLast((each) => each !== undefined);
  return { ...passage, sourceId: asked[0]!.attachments?.[0]?.id, level: level ?? 'Standard' };
}

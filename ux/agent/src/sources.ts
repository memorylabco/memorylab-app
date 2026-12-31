import type { Message } from './types';

type Answer = Pick<Extract<Message, { role: 'assistant' }>, 'read' | 'looked' | 'seenEarlier'>;

/** How many of the notes and pages an answer read show before the rest are counted. */
export const FIRST_SOURCES = 6;

/**
 * What an answer was given to read, in words. Only the model knows what it drew on, so this says only what it had.
 */
export function readNotice({ read = [], looked, seenEarlier }: Answer): string {
  const canUse = `It can also use ${seenEarlier ? 'what it saw earlier in this thread, and ' : ''}general knowledge.`;
  if (read.length) return `Study AI read the text of these for this answer. ${canUse}`;
  if (looked) return `Study AI looked through your notes for this answer, but read the text of none. ${canUse}`;
  return seenEarlier
    ? 'Study AI read nothing new for this answer. It can use what it saw earlier in this thread, and general knowledge.'
    : 'Study AI read none of your notes for this answer. It can use general knowledge.';
}

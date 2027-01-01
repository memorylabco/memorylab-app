// The content API ends an answer at 4,000 tokens: about 15,000 characters of English, and fewer in other languages.
const SAFE_LENGTH = 10_000;

const TOO_LONG_TO_WRITE =
  'This note is too long for you to write out again in one answer, here or in a tool call. Asked to translate it, or to rewrite all of it, ' +
  'write none of it: say that it is too long to do in one go, and offer to do one part of it. You can still answer questions on it and, if you have update_note, change some of its words.';

/** What the model is told beside a note too long for it to write out, or undefined. */
export const lengthWarning = (content: unknown) => (String(content ?? '').length > SAFE_LENGTH ? TOO_LONG_TO_WRITE : undefined);

// Written without spaces, a character takes about as much of an answer as four of English.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const LINE_WITH_NO_STOP = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|\|)/;

/** Whether an answer stopped in the middle of a sentence because it reached the limit. */
export function isCutShort(answer: string): boolean {
  const text = answer.trimEnd();
  if (text.length + 3 * (text.match(UNSPACED)?.length ?? 0) < SAFE_LENGTH) return false;
  const line = text.slice(text.lastIndexOf('\n') + 1);
  return /[\p{L}\p{N},;:(–—-]$/u.test(text) && !LINE_WITH_NO_STOP.test(line);
}

export const CUT_SHORT = '…\n\nThat was too long to finish in one answer. Ask for one part at a time.';

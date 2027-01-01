import { outsideCode } from '@memorylab/core/formulas';

/**
 * Study AI answers from the user's notes, so a web address in a reply is the model's own and is dropped: a markdown
 * link keeps only its text.
 */
export function withoutWebLinks(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\((?:https?:|www\.)[^)]*\)/gi, '$1')
    .replace(/<(?:https?:\/\/|www\.)[^>]*>/gi, '')
    .replace(/(?:https?:\/\/|www\.)[^\s)>\]|]+/gi, '')
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1');
}

/** An answer's markdown with no web links in its prose. Code stays as written. */
export const answerText = (markdown: string) => outsideCode(markdown, withoutWebLinks);

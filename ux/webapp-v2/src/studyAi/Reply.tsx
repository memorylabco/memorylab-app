import { outsideCode } from '../revision/code';
import { Formatted } from '../revision/Formatted';
import { withoutBegun } from '../revision/formulas';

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

/**
 * A reply's markdown, with no web links in its prose. Code is shown as written. While it is still `writing`, a formula
 * or a table's row shows once it is whole.
 */
export function Reply({ markdown, writing = false }: { markdown: string; writing?: boolean }) {
  return <Formatted answer markdown={outsideCode(writing ? withoutBegun(markdown) : markdown, withoutWebLinks)} className="study-ai-reply" />;
}

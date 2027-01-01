import type { Tokenizer } from 'marked';

const NOTHING = /(?!)/g;

// Returning false leaves the link to marked.
function withEscapesKept(tokenizer: Tokenizer): false {
  const { rules } = tokenizer;
  tokenizer.rules = { ...rules, other: { ...rules.other, outputLinkReplace: NOTHING } };
  return false;
}

/**
 * Tokenizers for marked that leave the backslash before a bracket in a link's text, which marked takes off before it
 * reads that text, so that `\[\[x\]\]` there would be a link to a note.
 */
export const linkEscapeTokenizers = {
  link(this: Tokenizer) {
    return withEscapesKept(this);
  },
  reflink(this: Tokenizer) {
    return withEscapesKept(this);
  },
};

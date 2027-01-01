import { linkEscapeTokenizers } from '@memorylab/core';
import { Mark } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';

const NAME = 'escapedCharacter';

// The marked the editor reads with.
new MarkdownManager().instance.use({ tokenizer: linkEscapeTokenizers });

let keys = 0;
const nextKey = () => (keys += 1);

export const EscapedCharacter = Mark.create({
  name: NAME,
  inclusive: false,
  markdownTokenName: 'escape',
  // Each escape has its own key, so two side by side stay apart and text typed between them takes no mark.
  addAttributes: () => ({ key: { default: null, parseHTML: nextKey, renderHTML: () => ({}) } }),
  parseMarkdown: (token, helpers) => helpers.applyMark(NAME, [helpers.createTextNode(token.text)], { key: nextKey() }),
  parseHTML: () => [{ tag: 'span[data-escaped]' }],
  renderHTML: () => ['span', { 'data-escaped': '' }, 0],
});

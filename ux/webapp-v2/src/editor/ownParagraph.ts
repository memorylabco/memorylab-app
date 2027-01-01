import { Extension } from '@tiptap/core';

/**
 * The type of the token for a paragraph that a tokenizer of ours reads. Marked adds some of the lines below a
 * `paragraph` to it by writing over the text of the last one it read itself, which for one of ours is another paragraph.
 */
export const ownParagraph = 'ownParagraph';

export const OwnParagraph = Extension.create({
  name: ownParagraph,
  markdownTokenName: ownParagraph,
  parseMarkdown: (token, helpers) => helpers.createNode('paragraph', undefined, helpers.parseInline(token.tokens ?? [])),
});

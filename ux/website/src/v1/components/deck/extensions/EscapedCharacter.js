import { Mark } from '@tiptap/core';
import { Markdown } from '@tiptap/markdown';

const NAME = 'escapedCharacter';
const ESCAPABLE = /[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]/g;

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

const isEscaped = (mark) => mark.type === NAME;

// The writer copies text as it is and opens a run of one mark once, so each backslash goes back into the text.
function withBackslashes(node) {
  if (node.type === 'text' && node.marks?.some(isEscaped)) {
    return { ...node, text: node.text.replace(ESCAPABLE, '\\$&'), marks: node.marks.filter((mark) => !isEscaped(mark)) };
  }
  return node.content ? { ...node, content: node.content.map(withBackslashes) } : node;
}

export const MarkdownWithEscapes = Markdown.extend({
  onBeforeCreate(event) {
    this.parent?.(event);
    const { editor } = this;
    editor.getMarkdown = () => editor.markdown.serialize(withBackslashes(editor.getJSON()));
  },
});

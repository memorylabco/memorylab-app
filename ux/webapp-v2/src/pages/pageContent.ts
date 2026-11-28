// v1 stores a page's content as TipTap's JSON document, and a page never written in has none.
// The editor and its saves carry it as JSON text, so it compares and drafts as a note's markdown does.

export const pageContentText = (content: unknown) => (content === undefined || content === null ? '' : JSON.stringify(content));

/** The content to open in the editor: a document, HTML as v1 would read a string, or nothing. */
export const pageContentOf = (text: string): unknown => (text === '' ? '' : JSON.parse(text));

type Node = { type?: string; text?: string; content?: Node[] };

const blocks = new Set(['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock']);

function plain(node: Node | undefined): string {
  if (!node || typeof node !== 'object') return '';
  if (typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return '\n';
  const text = Array.isArray(node.content) ? node.content.map(plain).join('') : '';
  return blocks.has(node.type ?? '') ? `${text}\n` : text;
}

/** A page's text without its formatting, for showing another version of it. */
export function pagePlainText(text: string): string {
  const content = pageContentOf(text);
  return (typeof content === 'string' ? content : plain(content as Node)).trim();
}

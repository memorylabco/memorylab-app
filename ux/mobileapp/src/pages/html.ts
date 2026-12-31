import type { PageNode } from './readPage';

// The names v2's page editor gives what each tag holds, so HTML and a stored document are read the same way.
const blockTypes: Record<string, string> = {
  p: 'paragraph',
  ul: 'bulletList',
  ol: 'orderedList',
  li: 'listItem',
  blockquote: 'blockquote',
  pre: 'codeBlock',
};

const markTypes: Record<string, string> = {
  strong: 'bold',
  b: 'bold',
  em: 'italic',
  i: 'italic',
  u: 'underline',
  s: 'strike',
  del: 'strike',
  strike: 'strike',
  code: 'code',
};

const otherBlocks = new Set(['div', 'section', 'article', 'header', 'footer', 'main', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'dl', 'dt', 'dd', 'figure']);

const withoutEnd = new Set(['br', 'hr', 'img', 'input', 'wbr', 'col', 'source']);

const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

function decoded(text: string) {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (entity, decimal?: string, hex?: string, name?: string) => {
    if (name) return named[name] ?? entity;
    const code = decimal ? Number(decimal) : parseInt(hex!, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

const HIDDEN = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>/gi;
const TAG = /<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;

type Open = { tag: string; node: PageNode & { content: PageNode[] } };

/** The document in a page's HTML. It reads the tags v1's editor writes, and keeps only the text of any other. */
export function documentOf(html: string): PageNode {
  const root: Open = { tag: '', node: { type: 'doc', content: [] } };
  const open = [root];
  const marks: string[] = [];
  const last = () => open[open.length - 1];
  const inside = (tag: string) => open.some((each) => each.tag === tag);
  const add = (node: PageNode) => void last().node.content.push(node);
  const close = (tag: string) => {
    if (inside(tag)) while (open.pop()!.tag !== tag);
  };
  const addText = (source: string) => {
    if (!source) return;
    const text = decoded(inside('pre') ? source : source.replace(/[ \t\r\n\f]+/g, ' '));
    add({ type: 'text', text, marks: marks.map((type) => ({ type })) });
  };

  const shown = html.replace(HIDDEN, '');
  let read = 0;
  for (const match of shown.matchAll(TAG)) {
    addText(shown.slice(read, match.index));
    read = match.index + match[0].length;
    const [, slash, name, attributes] = match;
    const tag = name.toLowerCase();
    const mark = markTypes[tag];
    const level = /^h([1-6])$/.exec(tag)?.[1];
    if (mark) {
      if (!slash) marks.push(mark);
      else if (marks.includes(mark)) marks.splice(marks.lastIndexOf(mark), 1);
    } else if (tag === 'br') add({ type: 'hardBreak' });
    else if (tag === 'hr') {
      close('p');
      add({ type: 'horizontalRule' });
    } else if (withoutEnd.has(tag) || !(level || blockTypes[tag] || otherBlocks.has(tag))) continue;
    else if (slash) close(tag);
    else {
      // A new block ends a paragraph left open, and a new item the one before it in its list.
      close('p');
      if (tag === 'li' && open.findLastIndex((each) => each.tag === 'li') > open.findLastIndex((each) => each.tag === 'ul' || each.tag === 'ol')) close('li');
      const start = /\bstart\s*=\s*["']?(\d+)/i.exec(attributes)?.[1];
      const node = {
        type: level ? 'heading' : (blockTypes[tag] ?? tag),
        attrs: level ? { level: Number(level) } : start ? { start: Number(start) } : {},
        content: [],
      };
      add(node);
      open.push({ tag, node });
    }
  }
  addText(shown.slice(read));
  return root.node;
}

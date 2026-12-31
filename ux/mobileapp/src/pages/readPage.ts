import { markerOf, readMarkdown, trimmed, type Block, type Marks, type Run } from '@/markdown/read';

import { documentOf } from './html';

/** A node of the document v2's page editor stores. One synced from elsewhere can lack any of these. */
export type PageNode = {
  type?: string;
  text?: string;
  marks?: { type?: string }[];
  attrs?: Record<string, unknown> | null;
  content?: PageNode[];
};

const marks = new Set(['bold', 'italic', 'strike', 'underline', 'code']);

const childrenOf = (node: PageNode) =>
  Array.isArray(node.content) ? node.content.filter((child) => typeof child === 'object' && child !== null) : [];

const isInline = (node: PageNode) => node.type === 'text' || node.type === 'hardBreak';

function marksOf(node: PageNode): Marks {
  const named = Array.isArray(node.marks) ? node.marks.map((mark) => mark?.type) : [];
  return Object.fromEntries(named.filter((name) => name && marks.has(name)).map((name) => [name, true]));
}

function runsOf(nodes: PageNode[]): Run[] {
  return nodes.flatMap((node): Run[] => {
    if (node.type === 'hardBreak') return [{ text: '\n' }];
    if (typeof node.text === 'string') return node.text ? [{ ...marksOf(node), text: node.text }] : [];
    return runsOf(childrenOf(node));
  });
}

const textOf = (node: PageNode) => runsOf([node]).map((run) => ('text' in run ? run.text : '')).join('');

const paragraphOf = (nodes: PageNode[]): Block[] => {
  const runs = trimmed(runsOf(nodes));
  return runs.length ? [{ kind: 'paragraph', runs }] : [];
};

// A page can't hold a table, so v2 keeps a pasted one as a code block of markdown.
function codeOf(node: PageNode): Block {
  const text = textOf(node);
  const [first, ...rest] = node.attrs?.language === 'markdown' ? readMarkdown(text) : [];
  return first?.kind === 'table' && rest.length === 0 ? first : { kind: 'code', runs: text ? [{ text }] : [] };
}

function blockOf(node: PageNode, depth: number): Block[] {
  const { attrs } = node;
  switch (node.type) {
    case 'paragraph':
      return paragraphOf(childrenOf(node));
    case 'heading': {
      const runs = trimmed(runsOf(childrenOf(node)));
      return runs.length ? [{ kind: 'heading', level: typeof attrs?.level === 'number' ? attrs.level : 1, runs }] : [];
    }
    case 'bulletList':
    case 'orderedList': {
      const start = node.type === 'bulletList' ? undefined : typeof attrs?.start === 'number' ? attrs.start : 1;
      const items = childrenOf(node).filter((item) => !isInline(item));
      return [{ kind: 'list', items: items.map((item, at) => ({ marker: markerOf(at, depth, start), blocks: blocksOf(childrenOf(item), depth + 1) })) }];
    }
    case 'blockquote':
      return [{ kind: 'quote', blocks: blocksOf(childrenOf(node), depth) }];
    case 'codeBlock':
      return [codeOf(node)];
    case 'horizontalRule':
      return [{ kind: 'rule' }];
    // The phone can't draw this one, but it can hold text and blocks that it can.
    default:
      return blocksOf(childrenOf(node), depth);
  }
}

function blocksOf(nodes: PageNode[], depth = 0): Block[] {
  const blocks: Block[] = [];
  let line: PageNode[] = [];
  const endLine = () => {
    blocks.push(...paragraphOf(line));
    line = [];
  };
  for (const node of nodes) {
    if (isInline(node)) line.push(node);
    else {
      endLine();
      blocks.push(...blockOf(node, depth));
    }
  }
  endLine();
  return blocks;
}

/** A page's content as the phone draws it: a stored document, or the HTML v1 could store in its place. */
export function readPage(content: unknown): Block[] {
  if (typeof content === 'string') return blocksOf([documentOf(content)]);
  return typeof content === 'object' && content !== null ? blocksOf([content as PageNode]) : [];
}

import { stripNoteLinks } from '@memorylab/core';
import { withBarsInFormulas } from '@memorylab/core/formulas';
import { Extension, type JSONContent, type MarkdownToken } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { Lexer, Marked, type marked } from 'marked';
import { Fragment, useMemo, type ReactNode } from 'react';

import { noteExtensions } from '../editor/noteMarkdown';
import { Formula } from './Formula';
import { formulaExtensions } from './formulas';
import { clozeParts } from './revision';
import { Scroller } from './Scroller';
import './Formatted.css';

type Cell = { tokens?: MarkdownToken[] };

// The note editor has no tables, so its schema has no nodes for these.
const Table = Extension.create({
  name: 'tableAsTable',
  markdownTokenName: 'table',
  parseMarkdown: (token, helpers) => {
    const row = (cells: Cell[], header: boolean): JSONContent => ({
      type: 'tableRow',
      content: cells.map((cell, column) => ({
        type: 'tableCell',
        attrs: { header, align: (token.align as (string | null)[] | undefined)?.[column] ?? null },
        content: helpers.parseInline(cell.tokens ?? []),
      })),
    });
    return { type: 'table', content: [row(token.header as Cell[], true), ...(token.rows as Cell[][]).map((cells) => row(cells, false))] };
  },
});

// Markdown hides a line it reads as a link's definition, which in a note is more often a footnote.
const DefinitionAsText = Extension.create({
  name: 'definitionAsText',
  markdownTokenName: 'def',
  parseMarkdown: (token, helpers) => ({ type: 'paragraph', content: [helpers.createTextNode((token.raw ?? '').trim())] }),
});

// TipTap adds its extensions to one marked for the whole page, where these would change how the note editor reads.
function ownMarked() {
  const own = new Marked();
  class OwnLexer extends Lexer {
    constructor(options = own.defaults) {
      super(options);
    }
  }
  return Object.assign(own, { Lexer: OwnLexer }) as unknown as typeof marked;
}

// Listed first, so they read their markdown rather than the note editor's own extensions.
const readerOf = (inNote: boolean) =>
  new MarkdownManager({ marked: ownMarked(), extensions: [Table, DefinitionAsText, ...noteExtensions({ inlineCode: true }), ...formulaExtensions(inNote)] });

const reader = readerOf(true);
const answerReader = readerOf(false);

/** The markdown's document, with a table the note editor's list reader keeps as its source read as a table. */
function read(from: MarkdownManager, markdown: string): JSONContent {
  const tablesOf = (node: JSONContent): JSONContent => ({
    ...node,
    ...(node.content
      ? { content: node.content.flatMap((child) => (child.type === 'markdownSource' ? (from.parse(textIn(child)).content ?? []) : [tablesOf(child)])) }
      : {}),
  });
  return tablesOf(from.parse(withBarsInFormulas(markdown)));
}

// Each blank stands in the markdown as one character of Unicode's private use area, which markdown reads as text.
const FIRST_BLANK = 0xe000;
const BLANK = /([\uE000-\uF8FF])/u;

type DrawBlank = (answer: ReactNode, number: number) => ReactNode;

const marks: Record<string, (inner: ReactNode) => ReactNode> = {
  bold: (inner) => <strong>{inner}</strong>,
  italic: (inner) => <em>{inner}</em>,
  strike: (inner) => <s>{inner}</s>,
  underline: (inner) => <u>{inner}</u>,
  code: (inner) => <code>{inner}</code>,
  noteLink: (inner) => <span className="formatted-note-link">{inner}</span>,
};

const addressOf = (node: JSONContent | undefined) => node?.marks?.find((mark) => mark.type === 'link')?.attrs?.href as string | undefined;

const linksNoNote = (node: JSONContent | undefined) => node?.marks?.some((mark) => mark.type === 'noteLink' && !mark.attrs?.noteId) ?? false;

/** Writes where each link goes after its text: a web link's address, unless the text is it, or that a note link has no note. */
function withAddresses(node: JSONContent): JSONContent {
  if (!node.content) return node;
  let linked = '';
  return {
    ...node,
    content: node.content.flatMap((child, at) => {
      const address = addressOf(child);
      if (linksNoNote(child) && !linksNoNote(node.content![at + 1])) return [child, { type: 'text', text: ' (no note linked)' }];
      if (!address) return [withAddresses(child)];
      linked += child.text ?? '';
      if (addressOf(node.content![at + 1]) === address) return [child];
      const shown = linked;
      linked = '';
      return shown === address ? [child] : [child, { type: 'text', text: ` (${address})` }];
    }),
  };
}

// A cell holds one line of markdown, so a line break in it is written as a tag.
const withBreaks = (text: (value: string) => ReactNode) => (value: string) =>
  value.split(/<br\s*\/?>/i).map((line, at) => (
    <Fragment key={at}>
      {at > 0 && <br />}
      {text(line)}
    </Fragment>
  ));

function drawTable(node: JSONContent, key: number, text: (value: string) => ReactNode): ReactNode {
  const [head, ...body] = node.content ?? [];
  const row = (cells: JSONContent, at: number) => (
    <tr key={at}>
      {cells.content?.map((cell, column) => {
        const Cell = cell.attrs?.header ? 'th' : 'td';
        return (
          <Cell key={column} style={cell.attrs?.align ? { textAlign: cell.attrs.align } : undefined}>
            {cell.content?.map((child, i) => draw(child, i, withBreaks(text)))}
          </Cell>
        );
      })}
    </tr>
  );
  return (
    <Scroller key={key} as="div" className="formatted-table">
      <table>
        <thead>{head && row(head, 0)}</thead>
        <tbody>{body.map(row)}</tbody>
      </table>
    </Scroller>
  );
}

function draw(node: JSONContent, key: number, text: (value: string) => ReactNode): ReactNode {
  const inner = () => node.content?.map((child, at) => draw(child, at, text));
  switch (node.type) {
    case 'text': {
      if (node.marks?.some((mark) => mark.type === 'noteLinkBracket')) return null;
      const shown = (node.marks ?? []).reduce((inside, mark) => marks[mark.type]?.(inside) ?? inside, text(node.text ?? ''));
      return <Fragment key={key}>{shown}</Fragment>;
    }
    case 'paragraph':
      return <p key={key}>{inner()}</p>;
    case 'heading': {
      const Heading = `h${Math.min(Math.max(Number(node.attrs?.level) || 1, 1), 6)}` as 'h1';
      return <Heading key={key}>{inner()}</Heading>;
    }
    case 'bulletList':
      return <ul key={key}>{inner()}</ul>;
    case 'orderedList':
      return (
        <ol key={key} start={typeof node.attrs?.start === 'number' ? node.attrs.start : undefined}>
          {inner()}
        </ol>
      );
    case 'listItem':
      return <li key={key}>{inner()}</li>;
    case 'blockquote':
      return <blockquote key={key}>{inner()}</blockquote>;
    case 'codeBlock':
      return (
        <pre key={key}>
          <code>{inner()}</code>
        </pre>
      );
    case 'table':
      return drawTable(node, key, text);
    case 'formula':
      return <Formula key={key} tex={String(node.attrs?.tex)} display={node.attrs?.display === true} />;
    case 'horizontalRule':
      return <hr key={key} />;
    case 'hardBreak':
      return <br key={key} />;
    default:
      return <Fragment key={key}>{inner()}</Fragment>;
  }
}

// A blank's answer sits inside a line, so one that markdown reads as more than a paragraph's text shows as written.
function inline(markdown: string): ReactNode {
  const blocks = reader.parse(markdown).content ?? [];
  const [only] = blocks;
  if (blocks.length !== 1 || only?.type !== 'paragraph') return stripNoteLinks(markdown);
  return only.content?.map((node, at) => draw(node, at, (value) => value));
}

const textIn = (node: JSONContent): string => node.text ?? (node.content ?? []).map(textIn).join('');

/**
 * Markdown formatted as a note reads it, with each note link as its text. With `blank`, each `{{answer}}` in it is
 * a cloze's blank, which `blank` draws. With `addresses`, each web link shows where it goes, and each
 * note link to no note says so. An `answer` is Study AI's own markdown, in which brackets always hold a formula.
 * With `heading`, all of it is the page's level-one heading.
 */
export function Formatted({
  markdown,
  className,
  blank,
  addresses = false,
  answer = false,
  heading = false,
}: {
  markdown: string;
  className: string;
  blank?: DrawBlank;
  addresses?: boolean;
  answer?: boolean;
  heading?: boolean;
}) {
  const isCloze = blank !== undefined;
  const { doc, answers } = useMemo((): { doc: JSONContent; answers: ReactNode[] } => {
    if (!isCloze) {
      const doc = read(answer ? answerReader : reader, markdown);
      return { doc: addresses ? withAddresses(doc) : doc, answers: [] };
    }
    const parts = clozeParts(markdown);
    const marked = parts.map((part) => ('answer' in part ? String.fromCharCode(FIRST_BLANK + part.blank - 1) : part.text));
    const answers = parts.flatMap((part) => ('answer' in part ? [inline(part.answer)] : []));
    const doc = read(reader, marked.join(''));
    const shown = textIn(doc);
    // Where markdown would hide a blank, the cloze shows as written, so no blank is lost.
    if (parts.some((part, at) => 'answer' in part && !shown.includes(marked[at]!))) {
      const written = parts.map((part, at) => ('answer' in part ? marked[at]! : stripNoteLinks(part.text))).join('');
      return { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: written }] }] }, answers };
    }
    return { doc, answers };
  }, [markdown, isCloze, addresses, answer]);

  const text = (value: string): ReactNode =>
    blank
      ? value.split(BLANK).map((piece, at) => {
          if (at % 2 === 0) return piece;
          const number = piece.charCodeAt(0) - FIRST_BLANK + 1;
          return <Fragment key={at}>{number <= answers.length ? blank(answers[number - 1], number) : piece}</Fragment>;
        })
      : value;

  // An h1 can't hold blocks, such as a list or a table.
  const role = heading ? { role: 'heading', 'aria-level': 1 } : undefined;
  return (
    <div {...role} className={`formatted ${className}`}>
      {doc.content?.map((node, at) => draw(node, at, text))}
    </div>
  );
}

import { stripNoteLinks } from '@memorylab/core';
import { Extension, type JSONContent, type MarkdownToken } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { Fragment, useMemo, type ReactNode } from 'react';

import { noteExtensions } from '../editor/noteMarkdown';
import { clozeParts } from './revision';

type Cell = { tokens?: MarkdownToken[] };

// A card has no tables, so each row shows as a line of its cells.
const TableAsText = Extension.create({
  name: 'tableAsText',
  markdownTokenName: 'table',
  parseMarkdown: (token, helpers) => ({
    type: 'paragraph',
    content: [token.header as Cell[], ...(token.rows as Cell[][])].flatMap((row, at) => [
      ...(at > 0 ? [{ type: 'hardBreak' }] : []),
      ...row.flatMap((cell, column) => [
        ...(column > 0 ? [helpers.createTextNode(' | ')] : []),
        ...helpers.parseInline(cell.tokens ?? []),
      ]),
    ]),
  }),
});

// Markdown hides a line it reads as a link's definition, which in a note is more often a footnote.
const DefinitionAsText = Extension.create({
  name: 'definitionAsText',
  markdownTokenName: 'def',
  parseMarkdown: (token, helpers) => ({ type: 'paragraph', content: [helpers.createTextNode((token.raw ?? '').trim())] }),
});

// Listed first, so they read a table and a definition rather than the note editor's own extensions.
const reader = new MarkdownManager({ extensions: [TableAsText, DefinitionAsText, ...noteExtensions({ inlineCode: true })] });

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
};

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
 * a cloze's blank, which `blank` draws.
 */
export function Formatted({ markdown, className, blank }: { markdown: string; className: string; blank?: DrawBlank }) {
  const isCloze = blank !== undefined;
  const { doc, answers } = useMemo((): { doc: JSONContent; answers: ReactNode[] } => {
    if (!isCloze) return { doc: reader.parse(markdown), answers: [] };
    const parts = clozeParts(markdown);
    const marked = parts.map((part) => ('answer' in part ? String.fromCharCode(FIRST_BLANK + part.blank - 1) : part.text));
    const answers = parts.flatMap((part) => ('answer' in part ? [inline(part.answer)] : []));
    const doc = reader.parse(marked.join(''));
    const shown = textIn(doc);
    // Where markdown would hide a blank, the cloze shows as written, so no blank is lost.
    if (parts.some((part, at) => 'answer' in part && !shown.includes(marked[at]!))) {
      const written = parts.map((part, at) => ('answer' in part ? marked[at]! : stripNoteLinks(part.text))).join('');
      return { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: written }] }] }, answers };
    }
    return { doc, answers };
  }, [markdown, isCloze]);

  const text = (value: string): ReactNode =>
    blank
      ? value.split(BLANK).map((piece, at) => {
          if (at % 2 === 0) return piece;
          const number = piece.charCodeAt(0) - FIRST_BLANK + 1;
          return <Fragment key={at}>{number <= answers.length ? blank(answers[number - 1], number) : piece}</Fragment>;
        })
      : value;

  return <div className={`formatted ${className}`}>{doc.content?.map((node, at) => draw(node, at, text))}</div>;
}

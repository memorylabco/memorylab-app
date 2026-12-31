import type { JSONContent } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { Fragment, useMemo, type ReactNode } from 'react';

import { noteExtensions } from '../editor/noteMarkdown';
import { clozeParts } from './revision';

const reader = new MarkdownManager({ extensions: noteExtensions({ inlineCode: true }) });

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

// A blank's answer sits inside a line, so it keeps its text's formatting but none of its blocks.
function inline(markdown: string): ReactNode {
  const runs: JSONContent[] = [];
  const collect = (node: JSONContent) =>
    node.type === 'text' || node.type === 'hardBreak' ? runs.push(node) : node.content?.forEach(collect);
  collect(reader.parse(markdown));
  return runs.map((node, at) => draw(node, at, (value) => value));
}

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
    return { doc: reader.parse(marked.join('')), answers: parts.flatMap((part) => ('answer' in part ? [inline(part.answer)] : [])) };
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

import type { ReactNode } from 'react';

/**
 * Study AI answers from the user's notes, so a web address in a reply is the model's own and is dropped: a markdown
 * link keeps only its text.
 */
export function withoutWebLinks(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\((?:https?:|www\.)[^)]*\)/gi, '$1')
    .replace(/<(?:https?:\/\/|www\.)[^>]*>/gi, '')
    .replace(/(?:https?:\/\/|www\.)[^\s)>\]]+/gi, '')
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1');
}

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
    if (/^(\*[^*].*\*|_[^_].*_)$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}

const BULLET = /^\s*[-*•]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;
const FENCE = /```[^\n]*\n?([\s\S]*?)(?:```|$)/g;

function prose(markdown: string, key: string): ReactNode[] {
  return withoutWebLinks(markdown)
    .split(/\n{2,}/)
    .map((chunk) => chunk.split('\n').filter((line) => line.trim()))
    .filter((lines) => lines.length > 0)
    .map((lines, index) => {
      const k = `${key}-${index}`;
      if (lines.every((line) => BULLET.test(line))) {
        return <ul key={k}>{lines.map((line, i) => <li key={i}>{inline(line.replace(BULLET, ''))}</li>)}</ul>;
      }
      if (lines.every((line) => NUMBERED.test(line))) {
        return <ol key={k}>{lines.map((line, i) => <li key={i}>{inline(line.replace(NUMBERED, ''))}</li>)}</ol>;
      }
      if (lines.length === 1 && /^#{1,6}\s/.test(lines[0]!)) {
        return <p key={k} className="study-ai-reply-heading">{inline(lines[0]!.replace(/^#{1,6}\s+/, ''))}</p>;
      }
      return <p key={k}>{lines.flatMap((line, i) => (i === 0 ? inline(line) : [<br key={`b${i}`} />, ...inline(line)]))}</p>;
    });
}

/** A reply's markdown, with no web links in its prose. Code is shown as written. */
export function Reply({ markdown }: { markdown: string }) {
  const blocks: ReactNode[] = [];
  let at = 0;
  for (const fence of markdown.matchAll(FENCE)) {
    blocks.push(...prose(markdown.slice(at, fence.index), `p${at}`));
    blocks.push(
      <pre key={`c${fence.index}`}>
        <code>{fence[1]}</code>
      </pre>,
    );
    at = fence.index + fence[0].length;
  }
  blocks.push(...prose(markdown.slice(at), `p${at}`));
  return <div className="study-ai-reply">{blocks}</div>;
}

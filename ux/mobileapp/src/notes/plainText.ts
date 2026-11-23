function marks(text: string) {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/\+\+(.+?)\+\+/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(\S(?:.*?\S)?)\*(?![\w*])/g, '$1$2')
    .replace(/(^|\W)_(\S(?:.*?\S)?)_(?!\w)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1');
}

// Odd parts are the insides of inline code, which keep their text as written.
function inline(line: string) {
  return line
    .split(/`([^`]+)`/)
    .map((part, index) => (index % 2 ? part : marks(part)))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function block(line: string) {
  if (/^\s*([-*_]\s*){3,}$/.test(line)) return '';
  return line
    .replace(/^\s*>\s?/, '')
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, '');
}

const fence = /^\s*(```|~~~)/;

// One line per block of the markdown the web's editor writes.
export function plainText(markdown: string): string {
  const lines = [];
  let inCode = false;
  for (const line of markdown.split('\n')) {
    if (fence.test(line)) inCode = !inCode;
    else if (inCode) lines.push(line);
    else {
      const text = inline(block(line));
      if (text) lines.push(text);
    }
  }
  return lines.join('\n');
}

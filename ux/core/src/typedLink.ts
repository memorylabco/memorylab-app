/** The `[[` being typed and the text after it, up to the caret. */
export type LinkQuery = { from: number; to: number; query: string };

type Inline = { isText: boolean; text?: string; nodeSize: number; marks: readonly { type: { name: string } }[] };

/** The part of ProseMirror's selection this reads. */
type Selection = {
  empty: boolean;
  $from: {
    pos: number;
    parentOffset: number;
    start(): number;
    parent: { isTextblock: boolean; type: { spec: { code?: boolean } }; forEach(read: (node: Inline, offset: number) => void): void };
  };
};

// In a link's text, and as a backslash-escaped bracket, a [[ starts nothing.
const TAKEN = new Set(['link', 'noteLink', 'noteLinkBracket', 'escapedCharacter']);
const NOT_TEXT = '￼';

/** The link being typed at the caret, for the editor to offer notes for. */
export function typedLink({ empty, $from }: Selection): LinkQuery | null {
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  let before = '';
  $from.parent.forEach((node, offset) => {
    const length = Math.min(node.nodeSize, $from.parentOffset - offset);
    if (length <= 0) return;
    const plain = node.isText && !node.marks.some((mark) => TAKEN.has(mark.type.name));
    before += plain ? node.text!.slice(0, length) : NOT_TEXT.repeat(length);
  });
  const open = before.lastIndexOf('[[');
  if (open < 0 || before[open - 1] === '[') return null;
  const query = before.slice(open + 2);
  if (query.includes(']') || query.includes(NOT_TEXT)) return null;
  return { from: $from.start() + open, to: $from.pos, query };
}

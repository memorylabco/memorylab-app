import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readMarkdown, type Block, type Cell, type Run } from './read';

// Lists as v1, v2 and the phone saved them, with nested items two spaces in under any marker.
const savedLists: { name: string; saved: string; shows: string[]; savesAs: string }[] = JSON.parse(
  readFileSync(join(__dirname, '../../../core/fixtures/lists-saved-two-spaces-in/lists.json'), 'utf8'),
);

const textOf = (runs: Run[]) => runs.map((run) => ('text' in run ? run.text : '')).join('');
const rowOf = (cells: Cell[]) => `| ${cells.map((cell) => textOf(cell.runs)).join(' | ')} |`;

/** Each block of text, with how many lists deep it is, a table as its markdown. */
function depths(blocks: Block[], depth = 0): string[] {
  return blocks.flatMap((block) => {
    switch (block.kind) {
      case 'list':
        // An item that opens with a list has no text of its own.
        return block.items.flatMap(({ blocks: [first, ...rest] }) => [
          ...(!first || first.kind === 'list' ? [`${depth + 1}: `] : []),
          ...(first ? depths([first, ...rest], depth + 1) : []),
        ]);
      case 'quote':
        return depths(block.blocks, depth);
      case 'table':
        return [`${depth}: ${[rowOf(block.header), `| ${block.header.map(() => '-').join(' | ')} |`, ...block.rows.map(rowOf)].join('\n')}`];
      case 'rule':
        return [];
      default:
        return [`${depth}: ${textOf(block.runs)}`];
    }
  });
}

const inQuote = (markdown: string) => markdown.replace(/^/gm, '> ');

test.each(savedLists)('a list saved two spaces in reads nested, as the editor reads it: $name', ({ saved, shows, savesAs }) => {
  expect(depths(readMarkdown(saved))).toEqual(shows);
  expect(depths(readMarkdown(savesAs))).toEqual(shows);
  expect(depths(readMarkdown(inQuote(saved)))).toEqual(shows);
});

test('what follows a list, and code in it, keeps its own indent', () => {
  const blocks = readMarkdown('1. a\n\n   ```\n     1. in\n   ```\n\nAfter\n\n    1. code\n\n- - -');

  expect(blocks).toMatchObject([
    { kind: 'list', items: [{ marker: '1.', blocks: [{ kind: 'paragraph' }, { kind: 'code', runs: [{ text: '  1. in' }] }] }] },
    { kind: 'paragraph', runs: [{ text: 'After' }] },
    { kind: 'code', runs: [{ text: '1. code' }] },
    { kind: 'rule' },
  ]);
});

const codeIn = (blocks: Block[]): string[] =>
  blocks.flatMap((block) => {
    if (block.kind === 'code') return [textOf(block.runs)];
    if (block.kind === 'list') return block.items.flatMap((item) => codeIn(item.blocks));
    return block.kind === 'quote' ? codeIn(block.blocks) : [];
  });

test.each([
  ['fenced from the item\u2019s own line', '1. ```md\n   1. title\n     more\n   ```\n2. end\n  1. sub', ['1. title\n  more'], ['1: 1. title\n  more', '1: end', '2: sub']],
  ['indented', '1. a\n\n       1. code\n         text\n2. end\n  1. sub', ['1. code\n  text'], ['1: a', '1: 1. code\n  text', '1: end', '2: sub']],
  ['fenced two spaces in', '1. a\n  ```\n  1. title\n    more\n  ```\n  1. sub', ['1. title\n  more'], ['1: a', '1: 1. title\n  more', '2: sub']],
  ['fenced and never closed', '1. ```\n   1. title\n2. end\n  1. sub', ['1. title'], ['1: 1. title', '1: end', '2: sub']],
])('code in a list keeps its spaces, %s', (_where, markdown, code, shows) => {
  const blocks = readMarkdown(markdown);

  expect(codeIn(blocks)).toEqual(code);
  expect(depths(blocks)).toEqual(shows);
});

// Were each list read to the end of the note, eight times as many would take over forty times as long.
test.each([
  ['many lists', 'Step:\n\n1. one\n2. two\n3. three\n\n'],
  ['lists of each kind in turn', '- one\n- two\n\n1. three\n  1. four\n\n'],
  ['lists between rules', '1. one\n---\n'],
])('%s take time in proportion to their length', (_what, unit) => {
  const [few, many] = [unit.repeat(200), unit.repeat(1600)];
  const time = (markdown: string) => {
    // The processor's time, which leaves out the waits for it on a busy machine.
    const start = process.cpuUsage();
    readMarkdown(markdown);
    return process.cpuUsage(start).user;
  };
  // Collecting garbage only ever adds to a time, so the shortest of several is the reader's own.
  const shortest = { few: Infinity, many: Infinity };
  for (let round = 0; round < 7; round += 1) {
    shortest.few = Math.min(shortest.few, time(few));
    shortest.many = Math.min(shortest.many, time(many));
  }

  expect(shortest.many / shortest.few).toBeLessThan(30);
});

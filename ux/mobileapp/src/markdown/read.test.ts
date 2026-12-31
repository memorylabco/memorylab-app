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

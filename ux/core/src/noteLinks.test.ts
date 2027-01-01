import { describe, it, expect } from 'vitest';
import { linkedNotes, pointLinks, stripNoteLinks } from './noteLinks';
import { canDrawTable } from './noteMarkdown';

describe('stripNoteLinks', () => {
    it('replaces a single note link with its display text', () => {
        expect(stripNoteLinks('See [[abc123|Spanish Grammar]] for details'))
            .toBe('See Spanish Grammar for details');
    });

    it('replaces multiple note links', () => {
        expect(stripNoteLinks('[[id1|Topic A]] and [[id2|Topic B]]'))
            .toBe('Topic A and Topic B');
    });

    it('handles a UUID as noteId', () => {
        expect(stripNoteLinks('Linked to [[f7a3b2c1-4a5b-4c6d-8e9f-123456789abc|My Note]]'))
            .toBe('Linked to My Note');
    });

    it('returns the string unchanged when no note links are present', () => {
        expect(stripNoteLinks('Plain text with no links')).toBe('Plain text with no links');
    });

    it('returns empty string unchanged', () => {
        expect(stripNoteLinks('')).toBe('');
    });

    it('does not strip standard markdown links', () => {
        const input = '[click here](https://example.com)';
        expect(stripNoteLinks(input)).toBe(input);
    });

    it('handles note link at the start of the string', () => {
        expect(stripNoteLinks('[[id|Title]] is important')).toBe('Title is important');
    });

    it('handles note link at the end of the string', () => {
        expect(stripNoteLinks('See [[id|Title]]')).toBe('See Title');
    });

    it('handles display text with spaces', () => {
        expect(stripNoteLinks('[[id|My Long Display Text]]')).toBe('My Long Display Text');
    });

    it('replaces a pending link (no pipe) with its title', () => {
        expect(stripNoteLinks('See [[Spanish Grammar]] for details'))
            .toBe('See Spanish Grammar for details');
    });

    it('replaces mixed resolved and pending links', () => {
        expect(stripNoteLinks('[[id1|Topic A]] links to [[Topic B]]'))
            .toBe('Topic A links to Topic B');
    });
});

describe('linkedNotes', () => {
    it('gives each note linked once, in order, from a table as from ordinary text', () => {
        const content = 'See [[krebs|Krebs cycle]].\n\n| Stage | Before |\n| --- | --- |\n| [[atp\\|ATP yield]] | [[krebs\\|the cycle]] |';

        expect(linkedNotes(content)).toEqual([
            { id: 'krebs', title: 'Krebs cycle' },
            { id: 'atp', title: 'ATP yield' },
        ]);
    });

    it('gives a link that comes after brackets that open none', () => {
        expect(linkedNotes('Type [[ to start a link. See [[krebs|Krebs cycle]] and [[[atp|ATP yield]].')).toEqual([
            { id: 'krebs', title: 'Krebs cycle' },
            { id: 'atp', title: 'ATP yield' },
        ]);
    });

    it('leaves out a link to a note not written yet', () => {
        expect(linkedNotes('See [[Krebs cycle]].')).toEqual([]);
    });
});

describe('pointLinks', () => {
  const point = (content: string) => pointLinks(content, 'Krebs cycle', 'krebs');

  it('points each link that names the title at the note, and no other', () => {
    expect(point('See [[Krebs cycle]], twice: [[Krebs cycle]], not [[Krebs]] or [[old|Krebs cycle]].')).toBe(
      'See [[krebs|Krebs cycle]], twice: [[krebs|Krebs cycle]], not [[Krebs]] or [[old|Krebs cycle]].',
    );
  });

  it.each([
    ['its rows', '| Step | Note |\n| --- | --- |\n| 1 | [[Krebs cycle]] |', '| Step | Note |\n| --- | --- |\n| 1 | [[krebs\\|Krebs cycle]] |'],
    ['its header', '| Step | [[Krebs cycle]] |\n| --- | --- |\n| 1 | ATP |', '| Step | [[krebs\\|Krebs cycle]] |\n| --- | --- |\n| 1 | ATP |'],
    ['a row without bars at its ends', 'Step | Note\n--- | ---\n1 | [[Krebs cycle]]', 'Step | Note\n--- | ---\n1 | [[krebs\\|Krebs cycle]]'],
    ['a table of one column', 'Note\n| --- |\n| [[Krebs cycle]] |', 'Note\n| --- |\n| [[krebs\\|Krebs cycle]] |'],
    ['a quote', '> | Step | Note |\n> | --- | --- |\n> | 1 | [[Krebs cycle]] |', '> | Step | Note |\n> | --- | --- |\n> | 1 | [[krebs\\|Krebs cycle]] |'],
    ['a list', '- Steps\n\n  | Step | Note |\n  | --- | --- |\n  | 1 | [[Krebs cycle]] |', '- Steps\n\n  | Step | Note |\n  | --- | --- |\n  | 1 | [[krebs\\|Krebs cycle]] |'],
  ])('writes the bar of a link in a table so it doesn’t end the cell, in %s', (_, content, pointed) => {
    expect(point(content)).toBe(pointed);
  });

  it('leaves a table that can be drawn as one that can', () => {
    const table = '| Step | Note |\n| --- | --- |\n| 1 | [[Krebs cycle]] |';

    expect(canDrawTable(table)).toBe(true);
    expect(canDrawTable(point(table))).toBe(true);
  });

  it('writes links around a table, and beside a bar in text, as in any text', () => {
    expect(point('[[Krebs cycle]] | ATP\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n[[Krebs cycle]]')).toBe(
      '[[krebs|Krebs cycle]] | ATP\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n[[krebs|Krebs cycle]]',
    );
  });

  it.each([['# See '], ['- See '], ['1. See '], ['> See ']])('writes a link in %j straight after a table as in any text', (start) => {
    const table = '| A | B |\n| --- | --- |\n| 1 | 2 |';

    expect(point(`${table}\n${start}[[Krebs cycle]]`)).toBe(`${table}\n${start}[[krebs|Krebs cycle]]`);
  });

  it('gives back a link that `linkedNotes` reads, in a table too', () => {
    expect(linkedNotes(point('| A | B |\n| --- | --- |\n| 1 | [[Krebs cycle]] |'))).toEqual([{ id: 'krebs', title: 'Krebs cycle' }]);
  });
});

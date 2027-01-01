import { describe, it, expect } from 'vitest';
import { linkedNotes, stripNoteLinks } from './noteLinks';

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

import { describe, expect, it } from 'vitest';
import { fileNewNote } from './newNoteFiling';

const unsettled = { deckIds: [], tags: [] };
const blank = { deckId: null, tags: [] };
const suggested = { deckId: 'deck-bio', tags: ['cells', 'exam'] };

describe('fileNewNote', () => {
  it('applies the suggested deck and tags under Autopilot, and asks nothing', () => {
    expect(fileNewNote({ mode: 'autopilot', suggested, note: blank, deckChosen: false, settled: unsettled })).toEqual({
      apply: { deckId: 'deck-bio', tags: ['cells', 'exam'] },
      ask: { tags: [] },
    });
  });

  it('asks about the suggested deck and tags under Copilot, and applies nothing', () => {
    expect(fileNewNote({ mode: 'copilot', suggested, note: blank, deckChosen: false, settled: unsettled })).toEqual({
      apply: { tags: [] },
      ask: { deckId: 'deck-bio', tags: ['cells', 'exam'] },
    });
  });

  it('offers no deck for a note already in one', () => {
    for (const mode of ['autopilot', 'copilot'] as const) {
      const filing = fileNewNote({ mode, suggested, note: { deckId: 'deck-art', tags: [] }, deckChosen: false, settled: unsettled });
      expect(filing.apply.deckId).toBeUndefined();
      expect(filing.ask.deckId).toBeUndefined();
    }
  });

  it('offers no deck once the person has picked one themselves, Ungrouped included', () => {
    for (const mode of ['autopilot', 'copilot'] as const) {
      const filing = fileNewNote({ mode, suggested, note: blank, deckChosen: true, settled: unsettled });
      expect(filing.apply.deckId).toBeUndefined();
      expect(filing.ask.deckId).toBeUndefined();
    }
  });

  it('offers no deck when none is suggested', () => {
    const filing = fileNewNote({
      mode: 'autopilot',
      suggested: { deckId: null, tags: ['cells'] },
      note: blank,
      deckChosen: false,
      settled: unsettled,
    });
    expect(filing.apply).toEqual({ tags: ['cells'] });
  });

  it('offers no tag the note has, in any case', () => {
    const filing = fileNewNote({
      mode: 'copilot',
      suggested,
      note: { deckId: null, tags: ['Cells'] },
      deckChosen: false,
      settled: unsettled,
    });
    expect(filing.ask.tags).toEqual(['exam']);
  });

  it('never offers again a deck or tag already applied or declined for the note', () => {
    for (const mode of ['autopilot', 'copilot'] as const) {
      const filing = fileNewNote({
        mode,
        suggested,
        note: blank,
        deckChosen: false,
        settled: { deckIds: ['deck-bio'], tags: ['CELLS'] },
      });
      expect(filing).toEqual(
        mode === 'autopilot'
          ? { apply: { tags: ['exam'] }, ask: { tags: [] } }
          : { apply: { tags: [] }, ask: { tags: ['exam'] } },
      );
    }
  });

  it('offers a tag suggested twice in different cases once', () => {
    const filing = fileNewNote({
      mode: 'autopilot',
      suggested: { deckId: null, tags: ['exam', 'Exam'] },
      note: blank,
      deckChosen: false,
      settled: unsettled,
    });
    expect(filing.apply.tags).toEqual(['exam']);
  });
});

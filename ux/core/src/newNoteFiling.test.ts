import { describe, expect, it } from 'vitest';
import { fileNewNote } from './newNoteFiling';

const unsettled = { deckIds: [], tags: [] };
const blank = { deckId: null, tags: [] };
const suggested = { deckId: 'deck-bio', tags: ['cells', 'exam'], newTags: [] };

type Input = Parameters<typeof fileNewNote>[0];

const file = (input: Omit<Input, 'knownTags'>) => fileNewNote({ knownTags: ['cells', 'exam'], ...input });

describe('fileNewNote', () => {
  it('applies the suggested deck and tags under Autopilot, and asks nothing', () => {
    expect(file({ mode: 'autopilot', suggested, note: blank, deckChosen: false, settled: unsettled })).toEqual({
      apply: { deckId: 'deck-bio', tags: ['cells', 'exam'] },
      ask: { tags: [] },
    });
  });

  it('asks about the suggested deck and tags under Copilot, and applies nothing', () => {
    expect(file({ mode: 'copilot', suggested, note: blank, deckChosen: false, settled: unsettled })).toEqual({
      apply: { tags: [] },
      ask: { deckId: 'deck-bio', tags: ['cells', 'exam'] },
    });
  });

  it('offers no deck for a note already in one', () => {
    for (const mode of ['autopilot', 'copilot'] as const) {
      const filing = file({ mode, suggested, note: { deckId: 'deck-art', tags: [] }, deckChosen: false, settled: unsettled });
      expect(filing.apply.deckId).toBeUndefined();
      expect(filing.ask.deckId).toBeUndefined();
    }
  });

  it('offers no deck once the person has picked one themselves, Ungrouped included', () => {
    for (const mode of ['autopilot', 'copilot'] as const) {
      const filing = file({ mode, suggested, note: blank, deckChosen: true, settled: unsettled });
      expect(filing.apply.deckId).toBeUndefined();
      expect(filing.ask.deckId).toBeUndefined();
    }
  });

  it('offers no deck when none is suggested', () => {
    const filing = file({
      mode: 'autopilot',
      suggested: { deckId: null, tags: ['cells'], newTags: [] },
      note: blank,
      deckChosen: false,
      settled: unsettled,
    });
    expect(filing.apply).toEqual({ tags: ['cells'] });
  });

  it('offers no tag the note has, in any case', () => {
    const filing = file({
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
      const filing = file({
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
    const filing = file({
      mode: 'autopilot',
      suggested: { deckId: null, tags: ['exam', 'Exam'], newTags: [] },
      note: blank,
      deckChosen: false,
      settled: unsettled,
    });
    expect(filing.apply.tags).toEqual(['exam']);
  });

  it('offers no suggested tag the person no longer has', () => {
    expect(
      fileNewNote({ mode: 'autopilot', suggested, note: blank, deckChosen: false, settled: unsettled, knownTags: ['exam'] }).apply.tags,
    ).toEqual(['exam']);
  });
});

describe('fileNewNote given new tags', () => {
  /** The tags offered for a note in no deck, the same whichever mode offers them. */
  const offered = ({
    tags = [],
    newTags,
    knownTags = [],
    noteTags = [],
    settledTags = [],
  }: {
    tags?: string[];
    newTags: string[];
    knownTags?: string[];
    noteTags?: string[];
    settledTags?: string[];
  }) => {
    const [autopilot, copilot] = (['autopilot', 'copilot'] as const).map((mode) =>
      fileNewNote({
        mode,
        suggested: { deckId: null, tags, newTags },
        note: { deckId: null, tags: noteTags },
        deckChosen: false,
        settled: { deckIds: [], tags: settledTags },
        knownTags,
      }),
    );
    expect(autopilot!.ask.tags).toEqual([]);
    expect(copilot!.apply.tags).toEqual([]);
    expect(copilot!.ask.tags).toEqual(autopilot!.apply.tags);
    return copilot!.ask.tags;
  };

  it('offers up to two when none of the person’s tags fit', () => {
    expect(offered({ newTags: ['membranes', 'organelles', 'energy'], knownTags: ['spanish'] })).toEqual(['membranes', 'organelles']);
  });

  it('offers none when one of the person’s tags fits', () => {
    expect(offered({ tags: ['biology'], newTags: ['membranes'], knownTags: ['biology'] })).toEqual(['biology']);
  });

  it('writes each in lower case, without a # or extra spaces', () => {
    expect(offered({ newTags: [' #Cell  Biology ', 'DNA'] })).toEqual(['cell biology', 'dna']);
  });

  it('leaves out one that is blank, over three words or over 30 characters', () => {
    expect(offered({ newTags: [' ', '#', 'how cells make energy', 'x'.repeat(31), 'x'.repeat(30)] })).toEqual(['x'.repeat(30)]);
  });

  it.each(['notes', 'Note', 'study', 'studies', 'study notes', 'general'])('leaves out one as broad as %s', (broad) => {
    expect(offered({ newTags: [broad, 'membranes'] })).toEqual(['membranes']);
  });

  it.each([
    ['cell', 'cells'],
    ['cells', 'Cell'],
    ['theories', 'theory'],
    ['class', 'classes'],
    ['cafe', 'café'],
    ['cell biology', 'cell-biology'],
    ['cell biology', 'CellBiology'],
  ])('offers for %s the tag the person has, %s, and no new one', (made, kept) => {
    expect(offered({ newTags: [made, 'membranes'], knownTags: [kept] })).toEqual([kept]);
  });

  it.each([
    ['organization', 'organisation'],
    ['haematology', 'hematology'],
    ['photosynthesis', 'photosynthseis'],
  ])('leaves out %s, spelled almost as the person’s %s', (made, kept) => {
    expect(offered({ newTags: [made, 'membranes'], knownTags: [kept] })).toEqual(['membranes']);
  });

  it.each([
    ['mitosis', 'meiosis'],
    ['hypertension', 'hypotension'],
    ['world war 2', 'world war 1'],
    ['rna', 'dna'],
    ['biology', 'cell biology'],
    ['ガス', 'カス'],
  ])('offers %s beside the person’s %s, a different subject', (made, kept) => {
    expect(offered({ newTags: [made], knownTags: [kept] })).toEqual([made]);
  });

  it('offers one of two that are near-copies of each other', () => {
    expect(offered({ newTags: ['membrane', 'membranes', 'energy'] })).toEqual(['membrane', 'energy']);
  });

  it('still offers the second once the first is on the note, or was declined', () => {
    const newTags = ['membranes', 'energy'];
    expect(offered({ newTags, noteTags: ['membranes'], knownTags: ['membranes'] })).toEqual(['energy']);
    expect(offered({ newTags, settledTags: ['membranes'] })).toEqual(['energy']);
  });

  it('offers none for a note with another tag, or that had one declined or removed', () => {
    const newTags = ['membranes', 'energy'];
    expect(offered({ newTags, noteTags: ['spanish'], knownTags: ['spanish'] })).toEqual([]);
    expect(offered({ newTags, settledTags: ['spanish'], knownTags: ['spanish'] })).toEqual([]);
    expect(offered({ newTags, noteTags: ['organelles', 'cristae'], settledTags: ['organelles', 'cristae'] })).toEqual([]);
  });

  it('never offers one again that the person removed, nor a near-copy of it', () => {
    expect(offered({ newTags: ['membranes'], settledTags: ['membranes'] })).toEqual([]);
    expect(offered({ newTags: ['membrane'], settledTags: ['membranes'] })).toEqual([]);
    expect(offered({ newTags: ['membrane'], settledTags: ['membranes'], knownTags: ['membranes'] })).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';

import { connection } from './connections';
import { connectionGraph, type GraphDeck, type GraphNote } from './connectionGraph';
import { groupByDeck } from './deckGroups';

const decks: GraphDeck[] = [
  { id: 'cells', title: 'Cell Biology', color: '#FBA73B', topic: false },
  { id: 'genetics', title: 'Genetics', topic: false },
  { id: 'biology', title: 'Biology', topic: true },
];

const note = (id: string, deckId: string | null, unwritten: string[] = []): GraphNote => ({ id, title: id, deckId, unwritten });

function grouped(notes: GraphNote[], pairs: [string, string][] = []) {
  const connections = pairs.map(([fromNoteId, toNoteId]) => connection('alice', { fromNoteId, toNoteId }));
  return groupByDeck(connectionGraph({ notes, connections, decks }, { scope: null, search: '', orphans: true }), decks);
}

describe('groupByDeck', () => {
  it('puts each deck’s notes in one group, those directly in a topic in one, and those in no deck in one, largest first', () => {
    const { groups } = grouped([
      note('krebs', 'cells'),
      note('atp', 'cells'),
      note('golgi', 'cells'),
      note('life', 'biology'),
      note('cell', 'biology'),
      note('ser', null),
    ]);

    expect(groups).toMatchObject([
      { kind: 'deck', title: 'Cell Biology', color: '#FBA73B', noteIds: ['krebs', 'atp', 'golgi'] },
      { kind: 'topic', title: 'Biology', noteIds: ['life', 'cell'] },
      { kind: 'none', title: 'Not in a deck', noteIds: ['ser'] },
    ]);
  });

  it('puts the notes of a deck that is gone with those in no deck', () => {
    const { groups } = grouped([note('lost', 'deleted-deck'), note('ser', null)]);

    expect(groups).toMatchObject([{ kind: 'none', noteIds: ['lost', 'ser'] }]);
  });

  it('leaves out the notes not written yet', () => {
    const { groups, links } = grouped([note('krebs', 'cells', ['ATP synthase'])]);

    expect(groups.map((group) => group.noteIds)).toEqual([['krebs']]);
    expect(links).toEqual([]);
  });

  it('joins two groups by one line for all the connections between their notes, either way, and none within a group', () => {
    const { groups, links } = grouped(
      [note('krebs', 'cells'), note('atp', 'cells'), note('dna', 'genetics'), note('ser', null)],
      [
        ['krebs', 'dna'],
        ['dna', 'atp'],
        ['krebs', 'atp'],
        ['ser', 'dna'],
      ],
    );
    const title = (id: string) => groups.find((group) => group.id === id)!.title;

    expect(links.map(({ source, target, connections }) => [[title(source), title(target)].sort(), connections])).toEqual([
      [['Cell Biology', 'Genetics'], 2],
      [['Genetics', 'Not in a deck'], 1],
    ]);
    expect(Object.fromEntries(groups.map((group) => [group.title, group.linked]))).toEqual({
      'Cell Biology': ['Genetics'],
      Genetics: ['Cell Biology', 'Not in a deck'],
      'Not in a deck': ['Genetics'],
    });
  });
});

import { describe, expect, it } from 'vitest';

import { connection, type Connection, type ConnectionFields } from './connections';
import { connectionGraph, type GraphNote, type GraphOptions } from './connectionGraph';

const everything: GraphOptions = { scope: null, search: '', orphans: true };

const note = (id: string, fields: Partial<GraphNote> = {}): GraphNote => ({ id, title: id, deckId: null, unwritten: [], ...fields });
const connected = (fields: ConnectionFields): Connection => connection('alice', fields);

/** Each node as its title and the titles it is linked to. */
const shown = (graph: ReturnType<typeof connectionGraph>) => Object.fromEntries(graph.nodes.map((node) => [node.title, node.linked]));

describe('connectionGraph', () => {
  it('draws each applied connection as a line with its type and reason', () => {
    const graph = connectionGraph(
      {
        notes: [note('krebs'), note('respiration')],
        connections: [connected({ fromNoteId: 'krebs', toNoteId: 'respiration', relation: 'partOf', reason: 'It is a stage of it.' })],
      },
      everything,
    );

    expect(graph.links).toEqual([
      { id: expect.any(String), source: 'krebs', target: 'respiration', relation: 'partOf', reason: 'It is a stage of it.' },
    ]);
    expect(shown(graph)).toEqual({ krebs: ['respiration'], respiration: ['krebs'] });
  });

  it('draws no connection waiting in To check, outdated or removed', () => {
    const graph = connectionGraph(
      {
        notes: [note('a'), note('b'), note('c'), note('d')],
        connections: [
          connected({ fromNoteId: 'a', toNoteId: 'b', state: 'toCheck' }),
          connected({ fromNoteId: 'a', toNoteId: 'c', state: 'outdated' }),
          connected({ fromNoteId: 'a', toNoteId: 'd', state: 'removed' }),
        ],
      },
      everything,
    );

    expect(graph.links).toEqual([]);
    expect(shown(graph)).toEqual({ a: [], b: [], c: [], d: [] });
  });

  it('draws no connection to a note it has not been given, such as an archived or deleted one', () => {
    const content = { notes: [note('a')], connections: [connected({ fromNoteId: 'a', toNoteId: 'archived' })] };

    const graph = connectionGraph(content, everything);

    expect(graph.links).toEqual([]);
    expect(shown(graph)).toEqual({ a: [] });
    expect(shown(connectionGraph(content, { ...everything, orphans: false }))).toEqual({});
  });

  it('shows a note not written yet once, linked to every note that names it', () => {
    const graph = connectionGraph(
      { notes: [note('mitochondria', { unwritten: ['Krebs cycle'] }), note('respiration', { unwritten: ['Krebs cycle'] })], connections: [] },
      everything,
    );

    const unwritten = graph.nodes.filter((node) => node.unwritten);
    expect(unwritten).toEqual([{ id: expect.any(String), title: 'Krebs cycle', deckId: null, unwritten: true, linked: ['mitochondria', 'respiration'] }]);
    expect(graph.links.map((link) => [link.source, link.target])).toEqual([
      ['mitochondria', unwritten[0]!.id],
      ['respiration', unwritten[0]!.id],
    ]);
  });

  it('narrows to a deck’s notes, leaving out their connections to notes outside it', () => {
    const graph = connectionGraph(
      {
        notes: [note('krebs', { deckId: 'cells' }), note('mitochondria', { deckId: 'cells' }), note('inheritance', { deckId: 'genetics' })],
        connections: [
          connected({ fromNoteId: 'mitochondria', toNoteId: 'krebs' }),
          connected({ fromNoteId: 'mitochondria', toNoteId: 'inheritance' }),
        ],
      },
      { ...everything, scope: { deckId: 'cells' } },
    );

    expect(shown(graph)).toEqual({ krebs: ['mitochondria'], mitochondria: ['krebs'] });
  });

  it('narrows to a topic’s notes, from every deck in it', () => {
    const graph = connectionGraph(
      {
        notes: [note('mitochondria', { deckId: 'cells' }), note('inheritance', { deckId: 'genetics' }), note('ser', { deckId: 'spanish' })],
        connections: [connected({ fromNoteId: 'mitochondria', toNoteId: 'inheritance' })],
      },
      { ...everything, scope: { topicId: 'biology', deckIds: ['cells', 'genetics'] } },
    );

    expect(shown(graph)).toEqual({ mitochondria: ['inheritance'], inheritance: ['mitochondria'] });
  });

  it('leaves out the notes with no connections without orphans', () => {
    const graph = connectionGraph(
      { notes: [note('krebs'), note('mitochondria'), note('ser')], connections: [connected({ fromNoteId: 'krebs', toNoteId: 'mitochondria' })] },
      { ...everything, orphans: false },
    );

    expect(shown(graph)).toEqual({ krebs: ['mitochondria'], mitochondria: ['krebs'] });
  });

  it('finds notes by title, ignoring case and accents, with the notes they connect to', () => {
    const graph = connectionGraph(
      {
        notes: [note('krebs', { title: 'Krebs cycle' }), note('mitochondria', { title: 'Mitochondria' }), note('cafe', { title: 'Café' })],
        connections: [connected({ fromNoteId: 'krebs', toNoteId: 'mitochondria' })],
      },
      { ...everything, search: ' KREBS ' },
    );

    expect(shown(connectionGraph({ notes: [note('cafe', { title: 'Café' })], connections: [] }, { ...everything, search: 'cafe' }))).toEqual({
      Café: [],
    });
    expect(shown(graph)).toEqual({ 'Krebs cycle': ['Mitochondria'], Mitochondria: ['Krebs cycle'] });
  });

  it('finds notes whose titles hold every word searched for, in any order, with either apostrophe', () => {
    const notes = [note('memory', { title: 'Working memory' }), note('hours', { title: 'Working hours' }), note('cell', { title: 'The cell’s wall' })];

    expect(shown(connectionGraph({ notes, connections: [] }, { ...everything, search: 'memory working' }))).toEqual({ 'Working memory': [] });
    expect(shown(connectionGraph({ notes, connections: [] }, { ...everything, search: "wall cell's" }))).toEqual({ 'The cell’s wall': [] });
  });

  it('lists the titles each note is linked to in order', () => {
    const graph = connectionGraph(
      {
        notes: [note('hub', { title: 'Hub' }), note('b', { title: 'Beta' }), note('a', { title: 'Alpha' })],
        connections: [connected({ fromNoteId: 'hub', toNoteId: 'b' }), connected({ fromNoteId: 'a', toNoteId: 'hub' })],
      },
      everything,
    );

    expect(shown(graph).Hub).toEqual(['Alpha', 'Beta']);
  });
});

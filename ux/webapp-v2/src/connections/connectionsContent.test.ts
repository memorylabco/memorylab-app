import { createDocument } from '@memorylab/storage';
import { describe, expect, it } from 'vitest';

import { nodeStorage } from '../agent/test/nodeStorage';
import { connectionsContent } from './connectionsContent';

const userId = 'alice';

describe('connectionsContent', () => {
  it('gives each note its deck’s colour, whether the deck is archived or not', () => {
    const { db } = nodeStorage();
    const deck = (id: string, color: string, isArchived: boolean) =>
      createDocument(db, { id, userId, contentType: 'deck', title: id, customization: { color }, isArchived });
    const note = (id: string, topicId: string | null) =>
      createDocument(db, { id, userId, contentType: 'note', title: id, content: '', tags: [], topicId });
    deck('cells', '#FBA73B', false);
    deck('genetics', '#E9C46A', true);
    note('krebs', 'cells');
    note('punnett', 'genetics');
    note('ser', null);

    const colours = Object.fromEntries(connectionsContent(db, userId).map((found) => [found.id, found.color]));

    expect(colours).toEqual({ krebs: '#FBA73B', punnett: '#E9C46A', ser: undefined });
  });
});

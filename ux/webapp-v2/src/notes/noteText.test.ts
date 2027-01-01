import { createNote, getDocument, writeLinkedNote } from '@memorylab/storage';
import { describe, expect, it } from 'vitest';

import { nodeStorage } from '../test/nodeStorage';
import { saveNoteText } from './noteText';

const userId = 'alice';
const opened = { title: 'Mitochondria', content: 'See [[Krebs cycle]] and [[ATP]].' };

function linkedElsewhere() {
  const { db } = nodeStorage();
  createNote(db, userId, 'n1', { ...opened, tags: [], topicId: null });
  writeLinkedNote(db, userId, 'krebs', 'Krebs cycle');
  return db;
}

describe('saveNoteText', () => {
  it('saves over a text whose [[title]] links were pointed at their notes elsewhere, pointing them in what it saves', () => {
    const db = linkedElsewhere();

    const saved = saveNoteText(
      db,
      userId,
      'n1',
      { title: 'Mitochondria', content: 'See [[Krebs cycle]], then [[ATP]] and [[Krebs cycle]] again.' },
      { bases: [opened], mayCreate: false },
    );

    expect(saved).toEqual({ kind: 'saved' });
    expect(getDocument(db, userId, 'n1')?.content).toBe('See [[krebs|Krebs cycle]], then [[ATP]] and [[krebs|Krebs cycle]] again.');
  });

  it('saves over a text whose [[title]] link was pointed at a new note beside a link of that title to another note', () => {
    const { db } = nodeStorage();
    const both = { title: 'Mitochondria', content: 'See [[Krebs cycle]] and [[old|Krebs cycle]].' };
    createNote(db, userId, 'n1', { ...both, tags: [], topicId: null });
    writeLinkedNote(db, userId, 'krebs', 'Krebs cycle');

    const saved = saveNoteText(db, userId, 'n1', { ...both, content: `${both.content} Mine.` }, { bases: [both], mayCreate: false });

    expect(saved).toEqual({ kind: 'saved' });
    expect(getDocument(db, userId, 'n1')?.content).toBe('See [[krebs|Krebs cycle]] and [[old|Krebs cycle]]. Mine.');
  });

  it('saves over a text whose link in a table was pointed at its note elsewhere, pointing it there in what it saves', () => {
    const { db } = nodeStorage();
    const table = { title: 'Steps', content: '[[Krebs cycle]]\n\n| Step | Note |\n| --- | --- |\n| 1 | [[Krebs cycle]] |' };
    createNote(db, userId, 'n1', { ...table, tags: [], topicId: null });
    writeLinkedNote(db, userId, 'krebs', 'Krebs cycle');

    const saved = saveNoteText(db, userId, 'n1', { ...table, content: `${table.content}\n| 2 | ATP |` }, { bases: [table], mayCreate: false });

    expect(saved).toEqual({ kind: 'saved' });
    expect(getDocument(db, userId, 'n1')?.content).toBe(
      '[[krebs|Krebs cycle]]\n\n| Step | Note |\n| --- | --- |\n| 1 | [[krebs\\|Krebs cycle]] |\n| 2 | ATP |',
    );
  });

  it('keeps a text edited elsewhere besides the links pointed at their notes, and says so', () => {
    const db = linkedElsewhere();
    const elsewhere = { title: 'Mitochondria', content: 'See [[krebs|Krebs cycle]] and [[ATP]]. Edited elsewhere.' };
    saveNoteText(db, userId, 'n1', elsewhere, { bases: [{ title: 'Mitochondria', content: 'See [[krebs|Krebs cycle]] and [[ATP]].' }], mayCreate: false });

    const saved = saveNoteText(db, userId, 'n1', { ...opened, content: `${opened.content} Mine.` }, { bases: [opened], mayCreate: false });

    expect(saved).toEqual({ kind: 'conflict', stored: elsewhere });
    expect(getDocument(db, userId, 'n1')?.content).toBe(elsewhere.content);
  });

  it('keeps a text retitled elsewhere as its links were pointed, and says so', () => {
    const db = linkedElsewhere();
    const elsewhere = { title: 'The mitochondrion', content: 'See [[krebs|Krebs cycle]] and [[ATP]].' };
    saveNoteText(db, userId, 'n1', elsewhere, { bases: [{ title: 'Mitochondria', content: elsewhere.content }], mayCreate: false });

    const saved = saveNoteText(db, userId, 'n1', { ...opened, content: `${opened.content} Mine.` }, { bases: [opened], mayCreate: false });

    expect(saved).toEqual({ kind: 'conflict', stored: elsewhere });
  });
});

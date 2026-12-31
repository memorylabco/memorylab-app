import { describe, expect, it } from 'vitest';

import { connection, namesTitle, relateQuestion, sourceOf, type ConnectionFields, type ConnectionRelation } from './connections';

const causes = (fields: Partial<ConnectionFields> = {}) =>
  connection('uid-1', { fromNoteId: 'curve', toNoteId: 'spacing', relation: 'causes', ...fields });

describe('relateQuestion', () => {
  it('asks the question the connection holds for the due note’s end', () => {
    const asked = causes({
      fromQuestion: 'What explains why spaced reviews work?',
      toQuestion: 'The forgetting curve: what technique does it lead to?',
    });

    expect(relateQuestion(asked, 'spacing', 'Forgetting curve')).toBe('The forgetting curve: what technique does it lead to?');
    expect(relateQuestion(asked, 'curve', 'Spaced repetition')).toBe('What explains why spaced reviews work?');
  });

  it('words a question from the type and direction when the due note’s end has none', () => {
    const asked = causes({ fromQuestion: 'What explains why spaced reviews work?' });

    expect(relateQuestion(asked, 'spacing', 'Forgetting curve')).toBe('What does Forgetting curve lead to?');
    expect(relateQuestion(causes(), 'curve', 'Spaced repetition')).toBe('What leads to Spaced repetition?');
  });

  it('words a question from the type when the end’s question is blank', () => {
    expect(relateQuestion(causes({ toQuestion: '  ' }), 'spacing', 'Forgetting curve')).toBe('What does Forgetting curve lead to?');
  });

  it('asks each end of a one-way type differently, naming the neighbour', () => {
    const oneWay: ConnectionRelation[] = ['prerequisite', 'exampleOf', 'partOf', 'causes'];
    for (const relation of oneWay) {
      const asked = connection('uid-1', { fromNoteId: 'a', toNoteId: 'b', relation });
      const forTo = relateQuestion(asked, 'b', 'Neighbour');
      const forFrom = relateQuestion(asked, 'a', 'Neighbour');
      expect(forTo, relation).toContain('Neighbour');
      expect(forFrom, relation).toContain('Neighbour');
      expect(forTo, relation).not.toBe(forFrom);
    }
  });

  it('asks either end of a two-way type the same way', () => {
    const twoWay: ConnectionRelation[] = ['contrastsWith', 'sameIdea'];
    for (const relation of twoWay) {
      const asked = connection('uid-1', { fromNoteId: 'a', toNoteId: 'b', relation });
      expect(relateQuestion(asked, 'b', 'Neighbour'), relation).toBe(relateQuestion(asked, 'a', 'Neighbour'));
      expect(relateQuestion(asked, 'b', 'Neighbour'), relation).toContain('Neighbour');
    }
  });

  it('asks what connects to the neighbour when the connection has no type', () => {
    const untyped = connection('uid-1', { fromNoteId: 'a', toNoteId: 'b' });

    expect(relateQuestion(untyped, 'b', 'Krebs cycle')).toBe('What connects to Krebs cycle?');
    expect(relateQuestion(untyped, 'a', 'Krebs cycle')).toBe('What connects to Krebs cycle?');
  });
});

describe('sourceOf', () => {
  it('is the note’s reference, which the notes of one capture share', () => {
    expect(sourceOf({ id: 'n1', referenceId: 'page-1' })).toBe('page-1');
  });

  it('is the note itself for a note with no reference, such as a Quick add', () => {
    expect(sourceOf({ id: 'n1' })).toBe('n1');
    expect(sourceOf({ id: 'n1', referenceId: '' })).toBe('n1');
    expect(sourceOf({ id: 'n1', referenceId: null })).toBe('n1');
  });
});

describe('namesTitle', () => {
  it.each([
    ['Julius Caesar: who became the first emperor as his adopted heir?', 'Julius Caesar'],
    ['The forgetting curve: what technique does it lead to?', 'Forgetting curve'],
    ['What leads to Café culture?', 'Cafe culture'],
    ['What is part of C++?', 'C++'],
  ])('finds in "%s" the title %s', (question, title) => {
    expect(namesTitle(question, title)).toBe(true);
  });

  it.each([
    ['What explains why spaced reviews work?', 'Forgetting curve'],
    ['What starts a relation between two sets?', 'Ion'],
    ['What starts a relation between two sets?', '  '],
  ])('does not find in "%s" the title %s', (question, title) => {
    expect(namesTitle(question, title)).toBe(false);
  });

  it('finds a title after a longer word that holds it', () => {
    expect(namesTitle('What relation does an ion have?', 'Ion')).toBe(true);
  });
});

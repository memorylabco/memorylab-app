import { describe, expect, it } from 'vitest';

import { changeParts, outcomeOf, turnsOf, wordsShown } from './changeParts';
import type { Message, OperationAction } from './types';

type Result = Extract<Message, { role: 'operation-result' }>;

const archive = (label: string): OperationAction => ({ type: 'archive_note', label, payload: { id: label } });
const result = (label: string, fields: Partial<Result> = {}): Result => ({
  role: 'operation-result',
  content: '',
  plan: { description: '', actions: [archive(label)] },
  approved: true,
  index: 0,
  total: 1,
  ...fields,
});

describe('what a change does beyond its line', () => {
  const update = (payload: Record<string, unknown>, before = {}): OperationAction => ({ type: 'update_note', label: 'Sleep', payload: { id: 'n1', ...payload }, before });

  it('is the words a small edit changes, from the note as it is now', () => {
    const action = update({ content: 'Sleep has five stages in all.' }, { content: 'Something older.' });

    expect(changeParts(action, { content: 'Sleep has four stages in all.' })).toEqual([
      { kind: 'edits', label: 'Changes to its text', edits: expect.arrayContaining([{ kind: 'removed', text: 'four' }, { kind: 'added', text: 'five' }]) },
    ]);
  });

  it('is both texts of a rewrite', () => {
    expect(changeParts(update({ content: 'All new words.' }, { content: 'Stages of sleep.' }))).toEqual([
      { kind: 'text', label: 'New text', markdown: 'All new words.' },
      { kind: 'text', label: 'Text it replaces', markdown: 'Stages of sleep.', old: true },
    ]);
  });

  it('is the text a delete removes, and nothing of one with no text', () => {
    const action: OperationAction = { type: 'delete_note', label: 'Sleep', payload: { id: 'n1' }, before: { content: 'Stages.' } };

    expect(changeParts(action)).toEqual([{ kind: 'text', label: 'Text it deletes', markdown: 'Stages.', old: true }]);
    expect(changeParts(action, { content: ' ' })).toEqual([]);
  });

  it('is every note a move or a change to several names, and what becomes of each', () => {
    const list = [{ title: 'A', deckTitle: 'Rest' }, { title: 'B', deckTitle: 'Brain', stays: true }, { title: '' }, { title: 'C', stays: true }];

    expect(changeParts({ type: 'move_note', label: '', payload: { list } })).toEqual([
      {
        kind: 'notes',
        label: 'Notes to move',
        notes: [
          { title: 'A', rest: ' from Rest' },
          { title: 'B', rest: ' already in Brain' },
          { title: 'Untitled', rest: '' },
          { title: 'C', rest: ' stays as it is' },
        ],
      },
    ]);
  });
});

describe('unchanged words between edits', () => {
  it('are cut to those beside a change when long, unless all are to show', () => {
    const long = `one ${'word '.repeat(80)}end`;
    const edits = [{ kind: 'removed' as const, text: 'a' }, { kind: 'same' as const, text: long }, { kind: 'added' as const, text: '\n' }];

    const shown = wordsShown(edits, false);

    expect(shown.map((edit) => edit.kind)).toEqual(['removed', 'same', 'cut', 'same', 'added']);
    expect(shown[1]!.text).toMatch(/^one /);
    expect(shown[3]!.text).toMatch(/end$/);
    expect(shown[1]!.text.length + shown[3]!.text.length).toBeLessThan(140);
    expect(shown[4]!.text).toBe('↵\n');
    expect(wordsShown(edits, true)[1]).toEqual({ kind: 'same', text: long });
  });
});

describe('what became of a turn of changes', () => {
  it.each([
    ['applied', [result('A', { batch: 'b' }), result('B', { batch: 'b' })], '2 changes applied', 'applied', []],
    ['cancelled', [result('A', { approved: false })], 'Changes cancelled', 'cancelled', []],
    ['partly made', [result('A', { batch: 'b' }), result('B', { unchanged: true })], '1 change applied', 'applied', ['1 change wasn’t made.']],
    ['not made', [result('A', { unchanged: true })], 'Changes not applied', 'failed', ['1 change wasn’t made.']],
    ['not saved', [result('A', { failed: true })], 'Changes not applied', 'failed', ['Study AI couldn’t save these changes. Nothing was changed.']],
  ])('says it was %s', (_, results, heading, state, notes) => {
    expect(outcomeOf(results)).toMatchObject({ heading, state, notes });
  });

  it('says what Undo left as it is', () => {
    expect(outcomeOf([result('A', { batch: 'b' })], { status: 'undone', kept: 2 })).toMatchObject({
      heading: 'Changes undone',
      state: 'undone',
      notes: ['2 items changed since, so Undo left those changes as they are.'],
    });
  });

  it('is gathered from the results of one turn, not of the next', () => {
    const history: Message[] = [
      { role: 'user', content: 'Tidy' },
      result('A', { index: 0, total: 2 }),
      result('B', { index: 1, total: 2 }),
      result('C', { index: 0 }),
      { role: 'assistant', content: 'Done.' },
    ];

    expect(turnsOf(history).map((turn) => ('results' in turn ? turn.results.length : turn.message.role))).toEqual(['user', 2, 1, 'assistant']);
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { completionReply } from '../test/fakeAiEndpoint';
import { agent, ai, context, db, reply, seed, seedDeck, seedNote, stored, useAgentHarness, userId } from '../test/harness';
import { quizMaterial } from './quizMaterial';
import {
  countedRight,
  formatOf,
  markAnswer,
  missedQuestions,
  NO_ANSWER,
  pointsOf,
  questionAgain,
  quizRecord,
  quizSummary,
  quizThread,
  skipped,
  verdict,
  withMark,
  withPick,
  writeQuestions,
  type QuizAnswer,
  type QuizMaterial,
  type QuizQuestion,
  type QuizScope,
} from './index';

useAgentHarness();

const material = (scope: QuizScope, shown?: Parameters<typeof quizMaterial>[3]) => quizMaterial(db, userId!, scope, shown);

const titles = (covered: QuizMaterial | null) => covered?.items.map((item) => item.title).sort();

describe('what a quiz covers', () => {
  it('is a note with the notes it links to, less those archived', () => {
    const krebs = seedNote({ title: 'Krebs cycle' });
    const old = seedNote({ title: 'Old', isArchived: true });
    const noteId = seedNote({ title: 'Mitochondria', content: `See [[${krebs}|Krebs cycle]] and [[${old}|Old]].` });

    const covered = material({ kind: 'note', noteId });

    expect(covered).toMatchObject({ title: 'Mitochondria', from: 'from 2 notes' });
    expect(titles(covered)).toEqual(['Krebs cycle', 'Mitochondria']);
  });

  it('is a note with the notes linked from a table in it', () => {
    const krebs = seedNote({ title: 'Krebs cycle' });
    const noteId = seedNote({ title: 'Mitochondria', content: `| Stage |\n| --- |\n| [[${krebs}\\|Krebs cycle]] |` });

    expect(titles(material({ kind: 'note', noteId }))).toEqual(['Krebs cycle', 'Mitochondria']);
  });

  it('is a note as its editor shows it, not as last saved', () => {
    const noteId = seedNote({ title: 'Mitochondria', content: 'Saved.' });

    expect(material({ kind: 'note', noteId }, [{ id: noteId, title: 'Mitochondrion', content: 'Typed.' }])).toMatchObject({
      title: 'Mitochondrion',
      items: [{ content: 'Typed.' }],
    });
  });

  it('is notes named in chat as their editors show them, one saved blank included', () => {
    const id = seedNote({ title: 'Untitled', content: '' });

    expect(material({ kind: 'notes', topic: 'Cells', notes: [{ id, title: 'Osmosis' }] }, [{ id, title: 'Osmosis', content: 'Typed.' }])).toMatchObject({
      items: [{ title: 'Osmosis', content: 'Typed.' }],
    });
  });

  it('is a deck’s notes, with the user’s other notes to draw wrong options from', () => {
    const deckId = seedDeck('Cell Biology');
    seedNote({ title: 'Mitochondria', topicId: deckId });
    seedNote({ title: 'Glycolysis' });

    const covered = material({ kind: 'deck', deckId });

    expect(covered).toMatchObject({ title: 'Cell Biology', from: 'from 1 note' });
    expect(titles(covered)).toEqual(['Mitochondria']);
    expect(covered!.others.map((note) => note.title)).toEqual(['Glycolysis']);
  });

  it('is the notes drawn from a deck before, and no others in it, once those are named', () => {
    const deckId = seedDeck('Cell Biology');
    const drawn = seedNote({ title: 'Mitochondria', topicId: deckId });
    const moved = seedNote({ title: 'Glycolysis' });
    seedNote({ title: 'Ribosomes', topicId: deckId });

    const covered = material({ kind: 'deck', deckId, noteIds: [drawn, moved, 'gone'] });

    expect(covered).toMatchObject({ title: 'Cell Biology', from: 'from 2 notes' });
    expect(titles(covered)).toEqual(['Glycolysis', 'Mitochondria']);
  });

  it('is nothing when there is no text to ask about', () => {
    const deckId = seedDeck('Empty');
    seedNote({ title: 'Blank', content: ' ', topicId: deckId });

    expect(material({ kind: 'deck', deckId })).toBeNull();
  });

  it('is no other note when one named by its id is gone', () => {
    seedNote({ title: 'Mitochondria' });

    expect(material({ kind: 'notes', topic: 'Cells', notes: [{ id: 'gone', title: 'Mitochondria' }] })).toBeNull();
    expect(titles(material({ kind: 'notes', topic: 'Cells', notes: [{ title: 'Mitochondria' }] }))).toEqual(['Mitochondria']);
  });

  it('is a page’s text', () => {
    const pageId = seed({
      contentType: 'page',
      title: 'Cells',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mitochondria make ATP.' }] }] },
    });

    expect(material({ kind: 'page', pageId })).toMatchObject({
      title: 'Cells',
      from: 'from the page',
      items: [{ content: 'Mitochondria make ATP.' }],
    });
  });
});

const option = (text: string, correct: boolean, noteId: string, why = '') => ({ text, correct, noteId, why });

const cells: QuizMaterial = {
  title: 'Cell Biology',
  from: 'from 1 note',
  count: 3,
  items: [{ id: 'krebs', kind: 'note', title: 'Krebs cycle', content: 'Runs in the matrix.' }],
  others: [{ id: 'etc', title: 'Electron transport chain', content: 'Sits on the cristae.' }],
};

const written = {
  kind: 'fact',
  question: 'Where does the Krebs cycle run?',
  topic: 'where the Krebs cycle runs',
  sourceId: 'krebs',
  answer: 'In the matrix.',
  explanation: 'Its enzymes sit in the matrix.',
  options: [
    option('The matrix', true, 'krebs'),
    option('The cristae', false, 'etc', 'They hold the electron transport chain.'),
    option('The outer membrane', false, 'etc'),
  ],
};

const fact: QuizQuestion = {
  kind: 'fact',
  question: written.question,
  topic: written.topic,
  source: cells.items[0]!,
  answer: written.answer,
  explanation: written.explanation,
  options: [
    { text: 'The matrix', correct: true, why: '' },
    { text: 'The cristae', correct: false, why: 'They hold the electron transport chain.' },
  ],
};
const reason: QuizQuestion = { ...fact, kind: 'reason', question: 'Why there?', topic: 'why it runs there' };

describe('asking for questions', () => {
  it('sends the notes to the quiz-questions preset, and keeps only wrong options from the user’s notes', async () => {
    const invented = { ...written, question: 'Invented?', options: [written.options[0], option('A', false, 'nowhere'), option('B', false, 'etc')] };
    const elsewhere = { ...written, question: 'From no note sent?', sourceId: 'other' };
    reply('/ai/completion', completionReply(JSON.stringify({ questions: [invented, elsewhere, written] })));

    const asked = await writeQuestions(context.ai, cells);

    expect(asked.map((question) => question.question)).toEqual(['Where does the Krebs cycle run?']);
    expect(asked[0]!.options.map((each) => each.text).sort()).toEqual(['The cristae', 'The matrix', 'The outer membrane']);
    expect(ai.sent[0]!.body.preset).toBe('quiz-questions');
    expect(JSON.parse(ai.sent[0]!.body.messages[0]!.content!)).toMatchObject({ count: 3, material: [{ id: 'krebs' }] });
  });
});

describe('marking a typed answer', () => {
  it('sends it to the quiz-marking preset with the note, and gives the verdict and its points', async () => {
    const points = [{ kind: 'got', text: 'the matrix' }, { kind: 'odd', text: 'dropped' }, { kind: 'missed', text: ' ' }];
    reply('/ai/completion', completionReply(JSON.stringify({ verdict: 'partly', points })));

    expect(await markAnswer(context.ai, reason, 'In the middle')).toEqual({
      outcome: 'partly',
      points: [{ kind: 'got', text: 'the matrix' }],
    });
    expect(ai.sent[0]!.body.preset).toBe('quiz-marking');
    expect(JSON.parse(ai.sent[0]!.body.messages[0]!.content!)).toMatchObject({
      response: 'In the middle',
      note: { content: 'Runs in the matrix.' },
    });
  });

  it('fails without a verdict', async () => {
    reply('/ai/completion', completionReply('{"points":[]}'));

    await expect(markAnswer(context.ai, reason, 'In the middle')).rejects.toThrow('no verdict');
  });
});

describe('the format of a question', () => {
  it.each([
    ['mixed', 'choices', 'typed'],
    ['quick', 'choices', 'choices'],
    ['words', 'typed', 'typed'],
  ] as const)('in %s is %s for a fact and %s for a why or how', (mode, forFact, forReason) => {
    expect(formatOf(fact, mode, NO_ANSWER)).toBe(forFact);
    expect(formatOf(reason, mode, NO_ANSWER)).toBe(forReason);
  });

  it('stays as it was answered when the switch changes after', () => {
    expect(formatOf(fact, 'words', withPick(fact, NO_ANSWER, 0))).toBe('choices');
  });
});

describe('what an answer scores', () => {
  const shown: QuizAnswer = { ...NO_ANSWER, choicesShown: true };
  const partly = { outcome: 'partly' as const, points: [{ kind: 'missed' as const, text: 'the enzymes' }] };

  it('is right for a right pick, partly right once choices were asked for, and missed for a wrong one', () => {
    expect(verdict(withPick(fact, NO_ANSWER, 0))).toBe('Right');
    expect(withPick(reason, shown, 0).outcome).toBe('partly');
    expect(verdict(withPick(reason, shown, 0))).toBe('Right, with choices');
    expect(withPick(fact, NO_ANSWER, 1).outcome).toBe('missed');
  });

  it('is the mark for a typed one, with its points, until the user says they were right', () => {
    const marked = withMark({ ...NO_ANSWER, typed: 'In the middle', marking: true }, partly);

    expect(marked).toMatchObject({ outcome: 'partly', marking: false });
    expect(pointsOf(reason, marked)).toEqual([{ kind: 'missed', lead: 'Missed:', text: 'the enzymes' }]);
    expect(countedRight(marked).outcome).toBe('right');
    expect(pointsOf(reason, countedRight(marked))).toEqual([{ kind: 'got', lead: 'Right:', text: reason.explanation }]);
  });

  it('is unchanged by a mark that comes after the question was answered another way', () => {
    const picked = withPick(reason, { ...shown, marking: true }, 1);

    expect(withMark(picked, partly)).toMatchObject({ outcome: 'missed', as: 'choices', marking: false });
    expect(withMark(picked).markFailed).toBe(false);
  });

  it('is left open when the marking fails', () => {
    const failed = withMark({ ...NO_ANSWER, marking: true });

    expect(failed).toMatchObject({ marking: false, markFailed: true });
    expect(failed.outcome).toBeUndefined();
  });
});

it('sums a quiz up by what went well and its gaps', () => {
  const right = withPick(fact, NO_ANSWER, 0);

  expect(quizSummary([fact, reason], [right, skipped(NO_ANSWER, 'typed')])).toEqual({
    score: '1 of 2 right',
    line: 'Strong on where the Krebs cycle runs. One gap to work on.',
    gaps: [1],
  });
  expect(quizSummary([fact], [right]).line).toBe('Strong on where the Krebs cycle runs. No gaps this time.');
});

describe('saving a finished quiz', () => {
  const record = (answers: QuizAnswer[]) =>
    quizRecord({ id: 'quiz-1', material: cells, scope: { kind: 'deck', deckId: 'cells' }, mode: 'mixed', questions: [fact, reason], answers, finishedAt: 1_700_000_000_000 });
  const typed: QuizAnswer = { ...NO_ANSWER, typed: ' In the middle ', as: 'typed', outcome: 'missed' };

  it('makes a conversation that holds each question’s outcome, what was answered and the answer', async () => {
    const threadId = await quizThread({ agent: async () => agent }).save(record([withPick(fact, NO_ANSWER, 1), typed]));

    expect(stored(threadId)).toMatchObject({ contentType: 'thread', name: 'Cell Biology quiz' });
    expect(await agent.threadHistory(threadId)).toEqual([
      { role: 'user', content: 'Quiz me on Cell Biology' },
      {
        role: 'quiz-summary',
        content: '',
        record: expect.objectContaining({
          title: 'Cell Biology',
          questions: [
            expect.objectContaining({ question: fact.question, source: 'Krebs cycle', outcome: 'missed', response: 'The cristae', answer: 'In the matrix.' }),
            expect.objectContaining({ question: reason.question, source: 'Krebs cycle', outcome: 'missed', response: 'In the middle', answer: 'In the matrix.' }),
          ],
        }),
      },
    ]);
  });

  it('keeps each question not answered right, to ask it again on its own, but not one an earlier version saved', async () => {
    const threadId = await quizThread({ agent: async () => agent }).save(record([withPick(fact, NO_ANSWER, 0), typed]));
    const [, saved] = await agent.threadHistory(threadId);
    if (saved?.role !== 'quiz-summary') throw new Error('The thread holds no quiz');

    const missed = missedQuestions(saved.record);

    expect(missed.map((question) => question.question)).toEqual([reason.question]);
    const again = questionAgain(missed[0]!, 'Runs in the matrix, as of today.');
    expect({ ...again, options: new Set(again.options) }).toEqual({
      ...reason,
      options: new Set(reason.options),
      source: { ...reason.source, content: 'Runs in the matrix, as of today.' },
    });
    const earlier = { ...saved.record, questions: saved.record.questions.map(({ again: _, ...question }) => question) };
    expect(missedQuestions(earlier)).toEqual([]);
  });

  it('puts it in the conversation that asked for it, once that one’s reply has ended', async () => {
    const threadId = await agent.createThread('Chat');
    let ended!: () => void;
    const after = new Promise<void>((resolve) => (ended = resolve));

    const saving = quizThread({ agent: async () => agent, threadId, after }).save(record([typed, typed]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await agent.threadHistory(threadId)).toEqual([]);
    ended();

    expect(await saving).toBe(threadId);
    expect((await agent.threadHistory(threadId)).map((message) => message.role)).toEqual(['quiz-summary']);
  });

  it('replaces it when it is saved again, and loads the agent again after that failed', async () => {
    let loads = 0;
    const thread = quizThread({
      agent: async () => {
        if (++loads === 1) throw new Error('offline');
        return agent;
      },
    });
    await expect(thread.save(record([typed, typed]))).rejects.toThrow('offline');

    const first = await thread.save(record([typed, typed]));
    const again = await thread.save(record([countedRight(typed), typed]));

    expect(again).toBe(first);
    const [, saved, ...rest] = await agent.threadHistory(first);
    expect(rest).toEqual([]);
    expect(saved).toMatchObject({ record: { questions: [{ outcome: 'right' }, { outcome: 'missed' }] } });
  });
});

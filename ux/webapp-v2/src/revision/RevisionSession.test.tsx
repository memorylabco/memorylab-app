import { localDate, ratingGaps, reviewDocument, schedulingSettings, type ExerciseKind } from '@memorylab/core';
import { createDocument, deleteDocument, saveConnection, saveRating, updateDocument } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { asDrawn } from '../test/asDrawn';
import { revisionApp } from './test/revisionApp';

const day = 86_400_000;
const dueAgo = (days: number) => ({ nextReviewDate: new Date(Date.now() - days * day).toISOString() });

const progress = () => screen.findByText(/^\d+ of \d+$/);
const rateButton = (rating: string) => screen.getByRole('button', { name: new RegExp(`^${rating}\\b`) });
const ratingNames = () =>
  screen
    .getAllByRole('button')
    .map((button) => /^(Forgot|Hard|Easy)\b/.exec(button.textContent ?? '')?.[1])
    .filter(Boolean);

/** The days until the note comes back that a rating button says. */
function daysShown(rating: string): number {
  const text = rateButton(rating).textContent ?? '';
  if (text.includes('Tomorrow')) return 1;
  const days = /Next in (\d+) days/.exec(text);
  if (!days) throw new Error(`No gap in "${text}"`);
  return Number(days[1]);
}

/** The local days from the review to the note's next one, as stored. */
function daysStored(reviewData: { nextReviewDate: string; lastReviewDate: string }) {
  const localDay = (iso: string) => Date.parse(localDate(new Date(iso))) / day;
  return localDay(reviewData.nextReviewDate) - localDay(reviewData.lastReviewDate);
}

async function reveal(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /^Show answer/ }));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('a card', () => {
  it('asks a flashcard, a cloze or a note’s title, and reveals its answer', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    app.note({
      title: 'Mitochondria',
      topicId: cells,
      reviewData: dueAgo(3),
      flashcard: { front: 'Why is the inner membrane folded?', back: 'For more surface area.', hint: 'Think about what happens on it.' },
    });
    app.note({ title: 'Respiration', topicId: cells, reviewData: dueAgo(2), cloze: { text: 'The Krebs cycle runs in the {{matrix}}.' } });
    app.note({ title: 'Golgi apparatus', topicId: cells, content: 'Packages proteins.', reviewData: dueAgo(1) });
    app.open(`/revision/session?decks=${cells}`);

    expect(await progress()).toHaveTextContent('1 of 3');
    const flashcard = screen.getByRole('article', { name: 'Flashcard' });
    expect(within(flashcard).getByText('Why is the inner membrane folded?')).toBeInTheDocument();
    expect(within(flashcard).getByText('Think about what happens on it.')).toBeInTheDocument();
    expect(within(flashcard).getByText('Cell Biology')).toBeInTheDocument();
    expect(within(flashcard).queryByText('For more surface area.')).not.toBeInTheDocument();
    await reveal(user);
    expect(within(flashcard).getByText('For more surface area.')).toBeInTheDocument();
    await user.click(rateButton('Easy'));

    expect(await progress()).toHaveTextContent('2 of 3');
    const cloze = screen.getByRole('article', { name: 'Cloze' });
    expect(within(cloze).queryByText('matrix')).not.toBeInTheDocument();
    expect(within(cloze).getByText('[1]')).toBeInTheDocument();
    await reveal(user);
    expect(within(cloze).getByText('matrix')).toBeInTheDocument();
    await user.click(rateButton('Easy'));

    expect(await progress()).toHaveTextContent('3 of 3');
    const note = screen.getByRole('article', { name: 'Note' });
    expect(within(note).getByText('Golgi apparatus')).toBeInTheDocument();
    expect(within(note).queryByText('Packages proteins.')).not.toBeInTheDocument();
    await reveal(user);
    expect(within(note).getByText('Packages proteins.')).toBeInTheDocument();
  });

  it.each([
    ['Flashcard', { flashcard: { front: 'Which general crossed the Alps with elephants?', back: 'Hannibal' } }],
    ['Cloze', { cloze: { text: '{{Hannibal}} crossed the Alps with elephants.' } }],
  ])('keeps the note’s title, which can be the answer, off a %s until its answer shows', async (name, fields) => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Hannibal', ...fields });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name });
    expect(card).not.toHaveTextContent('Hannibal');
    await reveal(user);
    expect(within(card).getByRole('button', { name: 'From note: Hannibal' })).toBeInTheDocument();
  });

  it('runs full screen, without the sidebar or top bar', async () => {
    const app = revisionApp();
    const id = app.note();
    app.open(`/revision/session?notes=${id}`);

    await progress();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
  });
});

const knownWell = (app: ReturnType<typeof revisionApp>, id: string) =>
  [2, 1].forEach((daysAgo) =>
    createDocument(app.db, reviewDocument(app.userId, id, 'Easy', new Date(Date.now() - daysAgo * day), { kind: 'recall' })),
  );

describe('a card’s question', () => {
  type App = ReturnType<typeof revisionApp>;
  const cards: [string, string, (app: App) => string][] = [
    ['Flashcard', 'What share must be immune?', (app) => app.note({ title: 'Measles', flashcard: { front: 'What share must be **immune**?', back: '93%' } })],
    ['Cloze', 'Oxygen is [1] and hydrogen is [2]', (app) => app.note({ title: 'Elements', cloze: { text: 'Oxygen is {{O}} and hydrogen is {{H}}' } })],
    ['Note', 'Krebs cycle', (app) => app.note({ title: 'Krebs cycle', content: 'It turns twice for each glucose.' })],
    [
      'Explain',
      'Golgi apparatus',
      (app) => {
        const id = app.note({ title: 'Golgi apparatus', content: 'Packages proteins.' });
        createDocument(app.db, reviewDocument(app.userId, id, 'Hard', new Date(Date.now() - day), { kind: 'recall' }));
        return id;
      },
    ],
    [
      'Relate',
      'What technique does it lead to?',
      (app) => {
        const id = app.note({ title: 'Spaced repetition' });
        const neighbour = app.note({ title: 'Forgetting curve' });
        saveConnection(app.db, app.userId, { fromNoteId: neighbour, toNoteId: id, relation: 'causes', toQuestion: 'What technique does it lead to?' });
        knownWell(app, id);
        return id;
      },
    ],
  ];

  it.each(cards)('is the page’s level-one heading, before and after its answer shows: %s', async (kind, question, make) => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.open(`/revision/session?notes=${make(app)}`);
    const card = await screen.findByRole('article', { name: kind });

    expect(screen.getAllByRole('heading', { level: 1 })).toEqual([within(card).getByRole('heading', { level: 1, name: question })]);

    await user.keyboard(' ');
    const shown = question.replace('[1]', 'O').replace('[2]', 'H');
    expect(within(card).getByRole('heading', { level: 1, name: shown })).toBeInTheDocument();
  });
});

describe('the exercise a card asks', () => {
  const asked = (
    app: ReturnType<typeof revisionApp>,
    id: string,
    rating: 'Hard' | 'Easy',
    daysAgo: number,
    kind: Exclude<ExerciseKind, 'relate'>,
  ) => createDocument(app.db, reviewDocument(app.userId, id, rating, new Date(Date.now() - daysAgo * day), { kind }));
  const todaysReview = (app: ReturnType<typeof revisionApp>, id: string) => app.stored(`review-${id}-${localDate(new Date())}`);

  it('asks a note last asked to recall it to explain it in your own words, then shows the note to compare', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Golgi apparatus', content: 'Packages proteins.' });
    asked(app, id, 'Hard', 1, 'recall');
    app.open(`/revision/session?notes=${id}`);

    const explain = await screen.findByRole('article', { name: 'Explain' });
    expect(within(explain).getByText('Golgi apparatus')).toBeInTheDocument();
    expect(within(explain).getByText(/in your own words/)).toBeInTheDocument();
    expect(within(explain).queryByText('Packages proteins.')).not.toBeInTheDocument();
    await reveal(user);
    expect(within(explain).getByText('Packages proteins.')).toBeInTheDocument();
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(todaysReview(app, id)).toMatchObject({ rating: 'Easy', exercise: 'explain', connectionId: null });
  });

  it('asks a note whose flashcard was asked last another way, and records that way', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Mitochondria', flashcard: { front: 'What makes ATP?', back: 'Mitochondria' } });
    asked(app, id, 'Hard', 1, 'flashcard');
    app.open(`/revision/session?notes=${id}`);

    const note = await screen.findByRole('article', { name: 'Note' });
    expect(within(note).queryByText('What makes ATP?')).not.toBeInTheDocument();
    await reveal(user);
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(todaysReview(app, id)).toMatchObject({ exercise: 'recall', connectionId: null });
  });

  it('asks the kind the note shown calls for, when the note changes as the session starts', async () => {
    const app = revisionApp();
    const id = app.note({ title: 'Respiration' });
    const release = app.holdReads('cardExercises');
    app.open(`/revision/session?notes=${id}`);

    await waitFor(() => expect(release.waiting()).toBeGreaterThan(0));
    updateDocument(app.db, app.userId, id, { cloze: { text: 'The Krebs cycle runs in the {{matrix}}.' } });
    act(release);

    const cloze = await screen.findByRole('article', { name: 'Cloze' });
    expect(within(cloze).getByText('[1]')).toBeInTheDocument();
  });

  it('asks again a card whose kind changed while its edit panel was open, its answer hidden', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Golgi apparatus', content: 'Packages proteins.' });
    app.open(`/revision/session?notes=${id}`);
    await reveal(user);
    expect(screen.getByRole('article', { name: 'Note' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit note' }));
    await screen.findByRole('dialog', { name: 'Edit note' });
    saveRating(app.db, app.userId, id, 'Hard', { kind: 'recall' }, schedulingSettings({}), new Date());
    await user.click(screen.getByRole('button', { name: /^Done · back to card/ }));

    const explain = await screen.findByRole('article', { name: 'Explain' });
    expect(within(explain).queryByText('Packages proteins.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Easy\b/ })).not.toBeInTheDocument();
    await reveal(user);
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(todaysReview(app, id)).toMatchObject({ rating: 'Easy', exercise: 'explain' });
  });

  it('asks a note known well on its own when it has no connections', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Spaced repetition', content: 'Reviews spread out over time.' });
    asked(app, id, 'Easy', 2, 'recall');
    asked(app, id, 'Easy', 1, 'explain');
    app.open(`/revision/session?notes=${id}`);

    const note = await screen.findByRole('article', { name: 'Note' });
    expect(within(note).getByText('Spaced repetition')).toBeInTheDocument();
    await reveal(user);
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(todaysReview(app, id)).toMatchObject({ exercise: 'recall', connectionId: null });
  });
});

describe('a card asking through a connection', () => {
  const todaysReview = (app: ReturnType<typeof revisionApp>, id: string) => app.stored(`review-${id}-${localDate(new Date())}`);

  it('shows the neighbour and the connection’s question for the due note, then the note and why they connect', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Spaced repetition', content: 'Reviews spread out over time.' });
    const neighbour = app.note({ title: 'Forgetting curve', reviewData: { nextReviewDate: new Date(Date.now() + 5 * day).toISOString() } });
    const { id: connectionId } = saveConnection(app.db, app.userId, {
      fromNoteId: neighbour,
      toNoteId: id,
      relation: 'causes',
      reason: 'Spacing reviews counters the forgetting the curve shows.',
      fromQuestion: 'What does spacing reviews work against?',
      toQuestion: 'The forgetting curve: what technique does it lead to?',
    });
    knownWell(app, id);
    app.open(`/revision/session?notes=${id}`);

    const relate = await screen.findByRole('article', { name: 'Relate' });
    expect(within(relate).getByText('The forgetting curve: what technique does it lead to?')).toBeInTheDocument();
    expect(within(relate).getAllByText(/forgetting curve/i)).toHaveLength(1);
    expect(within(relate).queryByText(/Spaced repetition/)).not.toBeInTheDocument();
    expect(within(relate).queryByText('Reviews spread out over time.')).not.toBeInTheDocument();
    expect(within(relate).queryByText(/counters the forgetting/)).not.toBeInTheDocument();

    await reveal(user);
    expect(within(relate).getByText('Spaced repetition')).toBeInTheDocument();
    expect(within(relate).getByText('Reviews spread out over time.')).toBeInTheDocument();
    expect(within(relate).getByText('Spacing reviews counters the forgetting the curve shows.')).toBeInTheDocument();
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(todaysReview(app, id)).toMatchObject({ rating: 'Easy', exercise: 'relate', connectionId });
    expect(app.stored(id)!.reviewData.lastReviewDate).toBeDefined();
  });

  it('shows the neighbour’s title above a question that doesn’t name it', async () => {
    const app = revisionApp();
    const id = app.note({ title: 'Spaced repetition' });
    const neighbour = app.note({ title: 'Forgetting curve' });
    saveConnection(app.db, app.userId, { fromNoteId: neighbour, toNoteId: id, relation: 'causes', toQuestion: 'What technique does it lead to?' });
    knownWell(app, id);
    app.open(`/revision/session?notes=${id}`);

    const relate = await screen.findByRole('article', { name: 'Relate' });
    expect(within(relate).getByText('Forgetting curve')).toBeInTheDocument();
    expect(within(relate).getByText('What technique does it lead to?')).toBeInTheDocument();
  });

  it('moves only the due note’s schedule, not its neighbour’s', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Spaced repetition' });
    const neighbourReviewData = { nextReviewDate: new Date(Date.now() + 5 * day).toISOString() };
    const neighbour = app.note({ title: 'Forgetting curve', reviewData: neighbourReviewData });
    saveConnection(app.db, app.userId, { fromNoteId: neighbour, toNoteId: id, relation: 'causes' });
    knownWell(app, id);
    const before = app.stored(id)!.reviewData;
    app.open(`/revision/session?notes=${id}`);

    await screen.findByRole('article', { name: 'Relate' });
    await reveal(user);
    await user.click(rateButton('Hard'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(app.stored(id)!.reviewData).not.toEqual(before);
    expect(app.stored(neighbour)!.reviewData).toEqual(neighbourReviewData);
    expect(todaysReview(app, neighbour)).toBeUndefined();
  });

  it('words the question from the connection’s type and direction when it holds none, and shows no reason it lacks', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Forgetting curve', content: 'Memory fades fast at first.' });
    const neighbour = app.note({ title: 'Spaced repetition' });
    saveConnection(app.db, app.userId, { fromNoteId: id, toNoteId: neighbour, relation: 'causes' });
    knownWell(app, id);
    app.open(`/revision/session?notes=${id}`);

    const relate = await screen.findByRole('article', { name: 'Relate' });
    expect(within(relate).getByText('What leads to Spaced repetition?')).toBeInTheDocument();
    await reveal(user);
    expect(within(relate).getByText('Memory fades fast at first.')).toBeInTheDocument();
    expect(within(relate).queryByText(/Why they connect/)).not.toBeInTheDocument();
  });

  it('asks the note on its own again after a Hard rating through its connection', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Spaced repetition' });
    const neighbour = app.note({ title: 'Forgetting curve' });
    saveConnection(app.db, app.userId, { fromNoteId: neighbour, toNoteId: id, relation: 'causes' });
    knownWell(app, id);
    const first = app.open(`/revision/session?notes=${id}`);
    await screen.findByRole('article', { name: 'Relate' });
    await reveal(user);
    await user.click(rateButton('Hard'));
    await screen.findByRole('heading', { name: 'Session complete' });
    first.unmount();

    app.open(`/revision/session?notes=${id}`);

    expect(await screen.findByRole('article', { name: /^(Note|Explain)$/ })).toBeInTheDocument();
  });
});

describe('a card’s formatting', () => {
  const askedBefore = (app: ReturnType<typeof revisionApp>, id: string, kinds: Exclude<ExerciseKind, 'relate'>[]) =>
    kinds.forEach((kind, at) =>
      createDocument(
        app.db,
        reviewDocument(app.userId, id, 'Easy', new Date(Date.now() - (kinds.length - at) * day), { kind }),
      ),
    );
  const noMarkup = (card: HTMLElement) => expect(card.textContent).not.toMatch(/[*`#]|\[\[|\]\]|(^|\s)-\s/);

  it('shows a flashcard’s front, hint and back formatted', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({
      title: 'Mitochondria',
      flashcard: {
        front: 'Why is the **inner membrane** folded?',
        hint: 'Think about *what happens* on it.',
        back: '- More `surface` area\n- More room for [[n1|ATP synthase]]',
      },
    });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Flashcard' });
    expect(within(card).getByRole('strong')).toHaveTextContent('inner membrane');
    expect(within(card).getByRole('emphasis')).toHaveTextContent('what happens');
    noMarkup(card);
    await reveal(user);
    const items = within(card).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['More surface area', 'More room for ATP synthase']);
    expect(within(items[0]!).getByRole('code')).toHaveTextContent('surface');
    noMarkup(card);
  });

  it('shows a cloze formatted, its blanks hidden until the answer shows, in formatting too', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({
      title: 'Respiration',
      cloze: { text: '**The Krebs cycle** runs in the {{matrix}}.\n\n- It makes **{{NADH}}**\n- And *FADH2*' },
    });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Cloze' });
    const [title, blank] = within(card).getAllByRole('strong');
    expect(title).toHaveTextContent('The Krebs cycle');
    expect(blank).toHaveTextContent(/^\[2\]$/);
    expect(within(card).getByText('[1]')).toBeInTheDocument();
    expect(within(card).getAllByRole('listitem')).toHaveLength(2);
    expect(within(card).getByRole('emphasis')).toHaveTextContent('FADH2');
    expect(within(card).queryByText(/matrix|NADH/)).not.toBeInTheDocument();
    noMarkup(card);

    await reveal(user);
    expect(within(card).getByText('matrix')).toBeInTheDocument();
    expect(within(card).getAllByRole('strong')[1]).toHaveTextContent(/^NADH$/);
    expect(within(card).queryByText(/\[\d\]/)).not.toBeInTheDocument();
  });

  it('shows a blank’s answer formatted, a note link in it as its text', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Respiration', cloze: { text: 'It makes {{[[n1|ATP]]}} and {{**NADH**}}.' } });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Cloze' });
    await reveal(user);
    expect(within(card).getByText('ATP')).toBeInTheDocument();
    expect(within(card).getByRole('strong')).toHaveTextContent(/^NADH$/);
    expect(card.textContent).not.toContain('n1');
    noMarkup(card);
  });

  it('shows a blank’s answer that markdown would read as a block’s marker as written', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Sums', cloze: { text: '1 {{+}} 2 = 3, {{#}} counts, and {{1. Argentina}} won.' } });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Cloze' });
    await reveal(user);
    expect(within(card).getByText('+')).toBeInTheDocument();
    expect(within(card).getByText('#')).toBeInTheDocument();
    expect(within(card).getByText('1. Argentina')).toBeInTheDocument();
  });

  it('shows a cloze’s table as a table, with its blanks', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Elements', cloze: { text: 'Name | Symbol\n--- | ---\nOxygen | {{O}}\n\nAnd {{H}} too.' } });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Cloze' });
    expect(within(card).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Oxygen', '[1]']);
    expect(within(card).getByText('[2]')).toBeInTheDocument();
    await reveal(user);
    expect(within(card).getByText('O')).toBeInTheDocument();
    expect(within(card).getByText('H')).toBeInTheDocument();
  });

  it('shows a cloze whose blank sits where markdown shows no text, such as a link’s address, unformatted with all its blanks', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Respiration', cloze: { text: 'The **Krebs** cycle, see [the page](https://example.com/{{matrix}}).' } });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Cloze' });
    expect(within(card).getByText('[1]')).toBeInTheDocument();
    await reveal(user);
    expect(within(card).getByText('matrix')).toBeInTheDocument();
  });

  it('shows a note’s table as a table, and keeps the lines markdown reads as link definitions as text', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Elements', content: 'Name | Symbol\n--- | ---\nOxygen | **O**\n\nSee note[^1].\n\n[^1]: https://example.com/oxygen' });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Note' });
    await reveal(user);
    expect(within(card).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Name', 'Symbol']);
    expect(within(card).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Oxygen', 'O']);
    expect(within(card).getByRole('strong')).toHaveTextContent('O');
    expect(card).toHaveTextContent('[^1]: https://example.com/oxygen');
  });

  it('shows a note’s formulas as maths, and brackets its writer typed as text', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Roots', content: 'Take $x_1$ and \\(\\sqrt{2}\\).\n\n$$ F = ma $$\n\nThis is \\[not a link\\] and \\(not a formula\\), for $5 to $10.' });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Note' });
    await reveal(user);
    await waitFor(() => expect(within(card).getAllByRole('math')).toHaveLength(3));
    expect(card).toHaveTextContent('This is [not a link] and (not a formula), for $5 to $10.');
  });

  it('asks for a blanked formula with braces in it, and answers with the formula', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Fractions', cloze: { text: 'Half is {{$\\frac{1}{2}$}} and energy is {{$m c^{2}$}}.' } });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Cloze' });
    expect(within(card).getByText(/Half is/)).toHaveTextContent('Half is [1] and energy is [2].');
    await reveal(user);
    expect(await within(card).findAllByRole('math')).toHaveLength(2);
    expect(card).not.toHaveTextContent(/\{\{|\}\}/);
  });

  it('shows a cloze with a blank inside a formula as written, with its blank', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Force', cloze: { text: 'Newton: $F = {{ma}}$.' } });
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Cloze' });
    expect(within(card).getByText('[1]')).toBeInTheDocument();
    await reveal(user);
    expect(within(card).getByText('ma')).toBeInTheDocument();
  });

  it.each([
    ['Note', []],
    ['Explain', ['recall']],
  ] as const)('shows the note’s content formatted on the %s card, its links as their text', async (name, kinds) => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({
      title: 'Respiration',
      content: '## Stages\n\n1. **Glycolysis** splits `C6H12O6`\n2. The [[k1|Krebs cycle]] and [[Electron transport]]',
    });
    askedBefore(app, id, [...kinds]);
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name });
    await reveal(user);
    expect(within(card).getByRole('heading', { name: 'Stages' })).toBeInTheDocument();
    const list = within(card).getByRole('list');
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Glycolysis splits C6H12O6',
      'The Krebs cycle and Electron transport',
    ]);
    expect(within(list).getByRole('strong')).toHaveTextContent('Glycolysis');
    expect(within(list).getByRole('code')).toHaveTextContent('C6H12O6');
    expect(card.textContent).not.toContain('k1');
    noMarkup(card);
  });

  it('shows the note’s content formatted on a card asking through a connection', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ title: 'Spaced repetition', content: '- **Spacing** counters forgetting\n- Reviews grow *further* apart' });
    const neighbour = app.note({ title: 'Forgetting curve' });
    saveConnection(app.db, app.userId, { fromNoteId: neighbour, toNoteId: id, relation: 'causes' });
    askedBefore(app, id, ['recall', 'recall']);
    app.open(`/revision/session?notes=${id}`);

    const card = await screen.findByRole('article', { name: 'Relate' });
    await reveal(user);
    expect(within(card).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Spacing counters forgetting',
      'Reviews grow further apart',
    ]);
    expect(within(card).getByRole('strong')).toHaveTextContent('Spacing');
    expect(within(card).getByRole('emphasis')).toHaveTextContent('further');
    noMarkup(card);
  });
});

describe('rating', () => {
  it('shows on Hard and Easy the gap that rating gives, and saves the review', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const first = app.note({ title: 'First', reviewData: dueAgo(2) });
    const second = app.note({ title: 'Second', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${first},${second}`);

    await reveal(user);
    expect(ratingNames()).toEqual(['Hard', 'Easy']);
    const easy = daysShown('Easy');
    await user.click(rateButton('Easy'));
    await progress();
    await reveal(user);
    const hard = daysShown('Hard');
    await user.click(rateButton('Hard'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(daysStored(app.stored(first)!.reviewData)).toBe(easy);
    expect(daysStored(app.stored(second)!.reviewData)).toBe(hard);
    expect(app.stored(`review-${first}-${localDate(new Date())}`)).toMatchObject({ noteId: first, rating: 'Easy' });
    expect(app.stored(`review-${second}-${localDate(new Date())}`)).toMatchObject({ noteId: second, rating: 'Hard' });
  });

  it('labels Hard and Easy apart when their gaps round to the same months', async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 28, 9, 0), toFake: ['Date'] });
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note();
    for (const daysAgo of [30, 27, 20]) {
      saveRating(app.db, app.userId, id, 'Easy', { kind: 'recall' }, schedulingSettings({}), new Date(Date.now() - daysAgo * day));
    }
    const { Hard, Easy } = ratingGaps(app.stored(id)!.reviewData, schedulingSettings({}));
    expect(Math.round(Hard / 30)).toBe(Math.round(Easy / 30));
    app.open(`/revision/session?notes=${id}`);

    await reveal(user);
    const gap = (rating: string) => /Next in .*/.exec(rateButton(rating).textContent ?? '')?.[0];
    expect(gap('Hard')).toMatch(/^Next in \d+ (days|weeks)$/);
    expect(gap('Hard')).not.toBe(gap('Easy'));
  });

  it('records in each review the exercise its card asked: the note as recall, or its flashcard or cloze', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const card = app.note({ title: 'Card', reviewData: dueAgo(3), flashcard: { front: 'What makes ATP?', back: 'Mitochondria' } });
    const blanks = app.note({ title: 'Blanks', reviewData: dueAgo(2), cloze: { text: 'The Krebs cycle runs in the {{matrix}}.' } });
    const plain = app.note({ title: 'Plain', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${card},${blanks},${plain}`);

    for (let left = 3; left > 0; left--) {
      await reveal(user);
      await user.click(rateButton('Easy'));
    }

    await screen.findByRole('heading', { name: 'Session complete' });
    const review = (id: string) => app.stored(`review-${id}-${localDate(new Date())}`);
    expect(review(card)).toMatchObject({ exercise: 'flashcard', connectionId: null });
    expect(review(blanks)).toMatchObject({ exercise: 'cloze', connectionId: null });
    expect(review(plain)).toMatchObject({ exercise: 'recall', connectionId: null });
  });

  it('puts Forgot first, bringing the note back tomorrow, with the Forgot setting on', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.settings({ forgotButton: true });
    const id = app.note();
    app.open(`/revision/session?notes=${id}`);

    await reveal(user);
    expect(ratingNames()).toEqual(['Forgot', 'Hard', 'Easy']);
    expect(daysShown('Forgot')).toBe(1);
    await user.click(rateButton('Forgot'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(daysStored(app.stored(id)!.reviewData)).toBe(1);
  });

  describe('across local midnight', () => {
    const reviewedBefore = (now: Date) => ({
      easeFactor: 2.5,
      interval: 2,
      repetitions: 2,
      lastReviewDate: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2, 9).toISOString(),
      nextReviewDate: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9).toISOString(),
    });

    it('shows the next day’s gaps from midnight, and rates with them', async () => {
      const beforeMidnight = new Date(2026, 10, 28, 23, 59, 59, 800);
      vi.useFakeTimers({ now: beforeMidnight, toFake: ['Date'] });
      const user = userEvent.setup();
      const app = revisionApp();
      const id = app.note({ reviewData: reviewedBefore(beforeMidnight) });
      app.open(`/revision/session?notes=${id}`);
      await reveal(user);
      const lateEvening = daysShown('Easy');

      vi.setSystemTime(new Date(2026, 10, 29, 0, 0, 1));
      await waitFor(() => expect(daysShown('Easy')).not.toBe(lateEvening));
      const afterMidnight = daysShown('Easy');
      await user.click(rateButton('Easy'));

      await screen.findByRole('heading', { name: 'Session complete' });
      expect(daysStored(app.stored(id)!.reviewData)).toBe(afterMidnight);
    });

    it('shows the new day’s gaps instead of rating when a button is pressed after midnight but before they change', async () => {
      const evening = new Date(2026, 10, 28, 22, 0);
      vi.useFakeTimers({ now: evening, toFake: ['Date'] });
      const user = userEvent.setup();
      const app = revisionApp();
      const id = app.note({ reviewData: reviewedBefore(evening) });
      app.open(`/revision/session?notes=${id}`);
      await reveal(user);
      const lateEvening = daysShown('Easy');

      vi.setSystemTime(new Date(2026, 10, 29, 0, 30));
      await user.click(rateButton('Easy'));

      expect(app.stored(id)!.reviewData.repetitions).toBe(2);
      const afterMidnight = daysShown('Easy');
      expect(afterMidnight).not.toBe(lateEvening);
      await user.click(rateButton('Easy'));

      await screen.findByRole('heading', { name: 'Session complete' });
      expect(daysStored(app.stored(id)!.reviewData)).toBe(afterMidnight);
    });
  });

  it('reschedules a note that isn’t due yet, like any review', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const notDue = { nextReviewDate: new Date(Date.now() + 5 * day).toISOString() };
    const id = app.note({ title: 'Not due for days', reviewData: notDue });
    app.open(`/revision/session?notes=${id}`);

    await reveal(user);
    const easy = daysShown('Easy');
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(app.stored(id)!.reviewData.nextReviewDate).not.toBe(notDue.nextReviewDate);
    expect(daysStored(app.stored(id)!.reviewData)).toBe(easy);
    expect(app.stored(`review-${id}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy' });
  });

  it('shows no gap for a note out of revision, and promises no return for it when the session completes', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const stopped = app.note({ title: 'Stopped', reviewData: { repetitions: 3, lastReviewDate: new Date(Date.now() - 4 * day).toISOString() } });
    const revised = app.note({ title: 'Revised', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${stopped},${revised}`);

    await reveal(user);
    expect(rateButton('Hard')).toHaveTextContent(/^Hard 1$/);
    expect(rateButton('Easy')).toHaveTextContent(/^Easy 2$/);
    await user.click(rateButton('Hard'));
    expect(await progress()).toHaveTextContent('2 of 2');
    await reveal(user);
    expect(daysShown('Hard')).toBeGreaterThan(0);
    await user.click(rateButton('Hard'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(screen.getByText(/^2 notes revised in 1 minute\./)).toHaveTextContent('1 marked Hard comes back sooner.');
    expect(app.stored(stopped)!.reviewData).not.toHaveProperty('nextReviewDate');
  });

  it('promises no return for a note out of revision marked Hard, nor says nothing was marked Hard', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const stopped = app.note({ reviewData: { repetitions: 3 } });
    app.open(`/revision/session?notes=${stopped}`);

    await reveal(user);
    await user.click(rateButton('Hard'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(screen.getByText(/^1 note revised in 1 minute\./)).toHaveTextContent(/^1 note revised in 1 minute\.$/);
  });

  it('shows the gaps from a rating saved elsewhere during the session before rating with them', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${id}`);
    await reveal(user);

    saveRating(app.db, app.userId, id, 'Forgot', { kind: 'recall' }, schedulingSettings({}), new Date());
    await user.click(rateButton('Easy'));

    expect(app.stored(`review-${id}-${localDate(new Date())}`)).toMatchObject({ rating: 'Forgot' });
    const shown = daysShown('Easy');
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(app.stored(`review-${id}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy' });
    expect(daysStored(app.stored(id)!.reviewData)).toBe(shown);
  });

  it('keeps the card it asked, with the gaps from a rating saved elsewhere that changed the note too', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({
      cloze: { text: 'The Krebs cycle runs in the {{matrix}}.' },
      reviewData: { easeFactor: 2.5, interval: 30, repetitions: 5, lastReviewDate: new Date(Date.now() - 31 * day).toISOString(), ...dueAgo(1) },
    });
    app.open(`/revision/session?notes=${id}`);
    await reveal(user);
    const gapBefore = rateButton('Easy').textContent;

    updateDocument(app.db, app.userId, id, { cloze: null });
    saveRating(app.db, app.userId, id, 'Forgot', { kind: 'recall' }, schedulingSettings({}), new Date());
    await user.click(rateButton('Easy'));

    await waitFor(() => expect(rateButton('Easy').textContent).not.toBe(gapBefore));
    expect(within(screen.getByRole('article', { name: 'Cloze' })).getByText('matrix')).toBeInTheDocument();
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(app.stored(`review-${id}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy', exercise: 'cloze' });
  });

  it('moves past a note deleted elsewhere during the session', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const ids = [app.note({ title: 'First', reviewData: dueAgo(2) }), app.note({ title: 'Second', reviewData: dueAgo(1) })];
    app.open(`/revision/session?notes=${ids.join(',')}`);
    await reveal(user);

    deleteDocument(app.db, app.userId, ids[0]);
    await user.click(rateButton('Easy'));

    expect(await progress()).toHaveTextContent('1 of 1');
    expect(screen.getByText('Second')).toBeInTheDocument();
  });

  it('moves past a note taken out of revision elsewhere during the session, without rating it', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    const first = app.note({ title: 'First', topicId: cells, reviewData: dueAgo(2) });
    const second = app.note({ title: 'Second', topicId: cells, reviewData: dueAgo(1) });
    app.open(`/revision/session?decks=${cells}`);
    expect(await progress()).toHaveTextContent('1 of 2');

    await act(() => app.storage.write('stopRevising', app.userId, second));
    await reveal(user);
    await user.click(rateButton('Easy'));

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(screen.getByText(/^1 note revised in 1 minute\./)).toBeInTheDocument();
    expect(app.stored(`review-${second}-${localDate(new Date())}`)).toBeUndefined();
    expect(app.stored(`review-${first}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy' });
  });

  it('takes the card on screen out when its note is taken out of revision elsewhere', async () => {
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    const first = app.note({ title: 'First', topicId: cells, reviewData: dueAgo(2) });
    app.note({ title: 'Second', topicId: cells, reviewData: dueAgo(1) });
    app.open(`/revision/session?decks=${cells}`);
    expect(await progress()).toHaveTextContent('1 of 2');

    await act(() => app.storage.write('stopRevising', app.userId, first));

    await waitFor(() => expect(screen.getByText(/^\d+ of \d+$/)).toHaveTextContent('1 of 1'));
    expect(screen.getByText('Second')).toBeInTheDocument();
  });

  it('rates once for a double press or a held key', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const first = app.note({ title: 'First', reviewData: dueAgo(2) });
    const second = app.note({ title: 'Second', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${first},${second}`);
    await reveal(user);

    const release = app.hold();
    await user.dblClick(rateButton('Easy'));
    await user.keyboard('{2>3}');
    await user.keyboard('1');
    act(release);

    expect(await progress()).toHaveTextContent('2 of 2');
    expect(app.stored(first)!.reviewData.repetitions).toBe(1);
    expect(app.stored(`review-${first}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy' });
    expect(app.stored(second)!.reviewData.repetitions).toBeUndefined();
  });
});

describe('the keys', () => {
  it('answer the first card when pressed the moment it is drawn', async () => {
    const app = revisionApp();
    const id = app.note();
    asDrawn('.session', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })));

    app.open(`/revision/session?notes=${id}`);

    expect(await screen.findByRole('button', { name: /^Easy/ })).toBeInTheDocument();
  });

  it('reveal with Space, then rate Hard with 1 and Easy with 2', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const first = app.note({ title: 'First', reviewData: dueAgo(2) });
    const second = app.note({ title: 'Second', reviewData: dueAgo(1) });
    app.open(`/revision/session?notes=${first},${second}`);
    await progress();

    await user.keyboard('1');
    expect(app.stored(first)!.reviewData.repetitions).toBeUndefined();
    await user.keyboard(' ');
    expect(rateButton('Hard')).toBeInTheDocument();
    await user.keyboard('1');
    expect(await progress()).toHaveTextContent('2 of 2');
    await user.keyboard(' 2');

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(app.stored(`review-${first}-${localDate(new Date())}`)).toMatchObject({ rating: 'Hard' });
    expect(app.stored(`review-${second}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy' });
  });

  it('rate Forgot with 1, Hard with 2 and Easy with 3 with the Forgot setting on', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.settings({ forgotButton: true });
    const ids = [app.note({ reviewData: dueAgo(3) }), app.note({ reviewData: dueAgo(2) }), app.note({ reviewData: dueAgo(1) })];
    app.open(`/revision/session?notes=${ids.join(',')}`);
    await progress();

    await user.keyboard(' 1');
    expect(await progress()).toHaveTextContent('2 of 3');
    await user.keyboard(' 2');
    expect(await progress()).toHaveTextContent('3 of 3');
    await user.keyboard(' 3');

    await screen.findByRole('heading', { name: 'Session complete' });
    const today = localDate(new Date());
    expect(ids.map((id) => app.stored(`review-${id}-${today}`)?.rating)).toEqual(['Forgot', 'Hard', 'Easy']);
  });

  it('do nothing while typing in a field', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note();
    app.open(`/revision/session?notes=${id}`);
    await progress();
    const field = document.body.appendChild(document.createElement('input'));

    await user.click(field);
    await user.keyboard(' ');
    expect(screen.queryByRole('button', { name: /^Easy/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Show answer/ }));
    await user.click(field);
    await user.keyboard('2');

    expect(app.stored(id)!.reviewData.repetitions).toBeUndefined();
    field.remove();
  });

  it('do nothing while the card’s menu is open', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note();
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.click(screen.getByRole('button', { name: 'More options' }));
    await screen.findByRole('menu');
    await user.keyboard(' ');
    expect(screen.queryByRole('button', { name: /^Easy/ })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());

    await user.keyboard(' ');
    expect(rateButton('Easy')).toBeInTheDocument();
  });
});

describe('the card’s menu', () => {
  it('opens the note', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note();
    const { path } = app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.click(screen.getByRole('button', { name: 'More options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Open note' }));

    expect(path()).toBe(`/notes/${id}`);
  });

  it('archives the note, taking it out of the rest of the session', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const ids = [app.note({ title: 'First', reviewData: dueAgo(3) }), app.note({ title: 'Second', reviewData: dueAgo(2) })];
    ids.push(app.note({ title: 'Third', reviewData: dueAgo(1) }));
    app.open(`/revision/session?notes=${ids.join(',')}`);
    expect(await progress()).toHaveTextContent('1 of 3');

    await user.click(screen.getByRole('button', { name: 'More options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }));

    await waitFor(() => expect(screen.getByText(/^\d+ of \d+$/)).toHaveTextContent('1 of 2'));
    expect(screen.getByText('Second')).toBeInTheDocument();
    expect(app.stored(ids[0])!.isArchived).toBe(true);
    expect(app.stored(ids[0])!.reviewData.repetitions).toBeUndefined();
  });

  it('stops revising the note, taking it out of the rest of the session and leaving it in the library', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    const ids = [app.note({ title: 'First', topicId: cells, reviewData: dueAgo(2) }), app.note({ title: 'Second', topicId: cells, reviewData: dueAgo(1) })];
    app.open(`/revision/session?decks=${cells}`);
    expect(await progress()).toHaveTextContent('1 of 2');

    await user.click(screen.getByRole('button', { name: 'More options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Stop revising' }));

    await waitFor(() => expect(screen.getByText(/^\d+ of \d+$/)).toHaveTextContent('1 of 1'));
    expect(screen.getByText('Second')).toBeInTheDocument();
    expect(await screen.findByText(/won’t come up in revision/)).toBeInTheDocument();
    expect(app.stored(ids[0])).toMatchObject({ title: 'First', isArchived: false });
    expect(app.stored(ids[0])!.reviewData).not.toHaveProperty('nextReviewDate');
  });

  it('offers no Stop revising for a note already stopped, as Practise these can bring up', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ reviewData: { repetitions: 3 } });
    app.open(`/revision/session?notes=${id}`);
    await progress();

    await user.click(screen.getByRole('button', { name: 'More options' }));

    expect(await screen.findByRole('menuitem', { name: 'Open note' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Stop revising' })).not.toBeInTheDocument();
  });

  it('leaves the keys working while the archive’s toast shows', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const ids = [app.note({ title: 'First', reviewData: dueAgo(2) }), app.note({ title: 'Second', reviewData: dueAgo(1) })];
    app.open(`/revision/session?notes=${ids.join(',')}`);
    await progress();

    await user.click(screen.getByRole('button', { name: 'More options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    await screen.findByText(/Note archived/);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    await user.keyboard(' 2');

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(app.stored(`review-${ids[1]}-${localDate(new Date())}`)).toMatchObject({ rating: 'Easy' });
  });
});

describe('a session whose notes can’t be read', () => {
  it('says so, and offers the way home', async () => {
    const app = revisionApp();
    const id = app.note();
    app.refuse('This browser keeps no lasting storage');
    const { path } = app.open(`/revision/session?notes=${id}`);

    expect(await screen.findByRole('alert')).toHaveTextContent('Your notes couldn’t be read');
    expect(path()).toBe(`/revision/session?notes=${id}`);
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
  });
});

describe('a session of given notes, as Home’s Practise these starts', () => {
  it('holds exactly those notes in that order, without the picker, skipping deleted and archived ones', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const later = app.note({ title: 'Later', reviewData: dueAgo(1) });
    const sooner = app.note({ title: 'Sooner', reviewData: dueAgo(5) });
    const archived = app.note({ title: 'Archived', isArchived: true });
    const { path } = app.open(`/revision/session?notes=${later},missing,${archived},${sooner}`);

    expect(await progress()).toHaveTextContent('1 of 2');
    expect(path()).toBe(`/revision/session?notes=${later},missing,${archived},${sooner}`);
    expect(screen.queryByRole('dialog', { name: 'Start revision' })).not.toBeInTheDocument();
    expect(screen.getByText('Later')).toBeInTheDocument();
    await reveal(user);
    await user.click(rateButton('Easy'));
    expect(await progress()).toHaveTextContent('2 of 2');
    expect(screen.getByText('Sooner')).toBeInTheDocument();
  });

  it('holds no more than the notes-per-session setting', async () => {
    const app = revisionApp();
    app.settings({ revisionNotesCount: 5 });
    const ids = Array.from({ length: 7 }, (_, n) => app.note({ title: `Note ${n}` }));
    app.open(`/revision/session?notes=${ids.join(',')}`);

    expect(await progress()).toHaveTextContent('1 of 5');
    expect(screen.getByText('Note 0')).toBeInTheDocument();
  });

  it('goes to the picker when none of them is left', async () => {
    const app = revisionApp();
    const archived = app.note({ isArchived: true });
    const { path } = app.open(`/revision/session?notes=${archived},missing`);

    await screen.findByRole('dialog', { name: 'Start revision' });
    expect(path()).toBe('/revision');
  });
});

describe('Session complete', () => {
  it('counts the notes revised, offers no Play again or quiz, and goes back home', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const ids = [app.note({ reviewData: dueAgo(2) }), app.note({ reviewData: dueAgo(1) })];
    const { path } = app.open(`/revision/session?notes=${ids.join(',')}`);
    await progress();

    await user.keyboard(' 1');
    await progress();
    await user.keyboard(' 2');

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(screen.getByText(/^2 notes revised in 1 minute\./)).toHaveTextContent('1 marked Hard comes back sooner.');
    expect(screen.getByText('1-day streak')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /play again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /play again/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/quiz/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /quiz/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /quiz/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Back to home' }));
    expect(path()).toBe('/');
  });

  it('says how many notes are still due today, when the session left some', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.settings({ revisionNotesCount: 1 });
    app.note({ reviewData: dueAgo(3) });
    app.note({ reviewData: dueAgo(2) });
    app.note({ reviewData: dueAgo(1) });
    app.note({ reviewData: dueAgo(-3) });
    app.open('/revision/session?decks=none');
    await progress();
    await user.keyboard(' 2');

    await screen.findByRole('heading', { name: 'Session complete' });
    expect(await screen.findByText('2 notes are still due today.')).toBeInTheDocument();
  });

  it('says nothing of notes still due when none are', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note();
    app.open('/revision/session?decks=none');
    await progress();
    await user.keyboard(' 2');

    await screen.findByRole('heading', { name: 'Session complete' });
    await screen.findByText('1-day streak');
    expect(screen.queryByText(/still due/)).not.toBeInTheDocument();
  });
});

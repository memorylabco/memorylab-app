import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revisionApp } from '../../revision/test/revisionApp';
import { fakeAi, type Model } from '../../suggestions/test/fakeCaptureSuggest';

type User = ReturnType<typeof userEvent.setup>;

const flashcard = { front: 'Why is the inner membrane folded?', back: 'For more surface area.', hint: 'ATP synthase.' };
const cloze = { title: 'Cristae', text: 'The inner membrane folds into {{cristae}}.', answers: ['cristae'] };
const written = { front: 'What has two membranes?', back: 'The mitochondrion.', hint: '' };

const DRAFTING = 'Drafting from your note…';
const KEPT = 'Kept your edits. Click Redraft for a new draft.';

async function details() {
  const panel = await screen.findByRole('complementary', { name: 'Note details' });
  await within(panel).findByRole('heading', { name: 'Details' });
  return panel;
}

const draftCard = (kind: 'flashcard' | 'cloze') =>
  screen.findByRole('group', { name: kind === 'flashcard' ? 'AI draft flashcard' : 'AI draft cloze' });

async function typeInNote(user: User, text: string) {
  const body = await screen.findByRole('textbox', { name: 'Note' });
  await user.click(body);
  const selection = document.getSelection()!;
  selection.selectAllChildren(body.lastElementChild ?? body);
  selection.collapseToEnd();
  await user.keyboard(text);
}

function seed(note: Record<string, unknown> = {}, model: Model = {}) {
  const app = revisionApp();
  const cells = app.deck('Cell Biology');
  app.note({ title: 'Tagged', content: 'Has a tag.', tags: ['organelles'] });
  app.note({
    id: 'n1',
    title: 'Mitochondria',
    content: 'Mitochondria have two membranes, see [[n9|glycolysis]].',
    tags: [],
    ...note,
  });
  const ai = fakeAi(app.firebase, { flashcard: () => flashcard, cloze: () => cloze, ...model });
  app.open('/notes/n1');
  return { app, ai, cells };
}

beforeEach(() => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a card drafted by the AI', () => {
  it('is drafted from the note on screen in one request when + Flashcard is clicked, and saved only once added', async () => {
    const user = userEvent.setup();
    const { app, ai, cells } = seed();
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    const draft = await draftCard('flashcard');
    expect(await within(draft).findByText(flashcard.front)).toBeInTheDocument();
    expect(within(draft).getByText(flashcard.back)).toBeInTheDocument();
    expect(app.stored('n1')?.flashcard).toBeUndefined();
    expect(ai.sent).toEqual([
      {
        kind: 'flashcard',
        title: 'Mitochondria',
        content: 'Mitochondria have two membranes, see glycolysis.',
        decks: [{ id: cells, title: 'Cell Biology' }],
        tags: ['organelles'],
        userId: app.userId,
      },
    ]);

    await user.click(within(draft).getByRole('button', { name: 'Add card' }));

    await waitFor(() => expect(app.stored('n1')?.flashcard).toEqual(flashcard));
    expect(ai.sent).toHaveLength(1);
  });

  it('is drafted again by Redraft, and a cloze is saved with its answers', async () => {
    const user = userEvent.setup();
    let drafts = 0;
    const second = { title: 'Matrix', text: 'The Krebs cycle runs in the {{matrix}}.', answers: ['matrix'] };
    const { app, ai } = seed({}, { cloze: () => (++drafts === 1 ? cloze : second) });
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add cloze' }));
    const draft = await draftCard('cloze');
    await within(draft).findByText('cristae');
    await user.click(within(draft).getByRole('button', { name: 'Redraft' }));
    await within(draft).findByText('matrix');
    await user.click(within(draft).getByRole('button', { name: 'Add card' }));

    await waitFor(() => expect(app.stored('n1')?.cloze).toEqual(second));
    expect(ai.sent.map((sent) => sent.kind)).toEqual(['cloze', 'cloze']);
  });

  it('is not saved when discarded, before or after it arrives', async () => {
    const user = userEvent.setup();
    const { app, ai } = seed();
    const panel = await details();
    const release = ai.hold();

    await user.click(within(panel).getByRole('button', { name: 'Add cloze' }));
    expect(await within(await draftCard('cloze')).findByText(DRAFTING)).toBeInTheDocument();
    await user.click(within(await draftCard('cloze')).getByRole('button', { name: 'Discard' }));
    release();
    await waitFor(() => expect(screen.queryByRole('group', { name: 'AI draft cloze' })).toBeNull());

    await user.click(within(panel).getByRole('button', { name: 'Add cloze' }));
    await within(await draftCard('cloze')).findByText('cristae');
    await user.click(within(await draftCard('cloze')).getByRole('button', { name: 'Discard' }));

    expect(screen.queryByRole('group', { name: 'AI draft cloze' })).toBeNull();
    expect(within(panel).getByRole('heading', { name: 'Cards · 0' })).toBeInTheDocument();
    expect(app.stored('n1')?.cloze).toBeUndefined();
  });

  it('opens in the form on Edit, where a redraft that arrives after you typed keeps what you typed', async () => {
    const user = userEvent.setup();
    const { app, ai } = seed();
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    const draft = await draftCard('flashcard');
    await within(draft).findByText(flashcard.front);
    await user.click(within(draft).getByRole('button', { name: 'Edit' }));
    const form = await screen.findByRole('form', { name: 'New flashcard' });
    expect(within(form).getByLabelText('Front')).toHaveValue(flashcard.front);

    const release = ai.hold();
    await user.click(within(form).getByRole('button', { name: 'Redraft' }));
    await within(form).findByText(DRAFTING);
    await user.type(within(form).getByLabelText('Back'), ' Mine.');
    release();

    expect(await within(form).findByText(KEPT)).toBeInTheDocument();
    expect(within(form).getByLabelText('Back')).toHaveValue(`${flashcard.back} Mine.`);
    await user.click(within(form).getByRole('button', { name: 'Add card' }));
    await waitFor(() => expect(app.stored('n1')?.flashcard).toEqual({ ...flashcard, back: `${flashcard.back} Mine.` }));
  });

  it('says the draft is unchanged when a Redraft fails', async () => {
    const user = userEvent.setup();
    const { ai } = seed();
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    const draft = await draftCard('flashcard');
    await within(draft).findByText(flashcard.front);
    ai.fail = 502;
    await user.click(within(draft).getByRole('button', { name: 'Redraft' }));

    expect(await within(draft).findByText(/Couldn’t draft this card, so it’s unchanged/)).toBeInTheDocument();
    expect(within(draft).getByText(flashcard.front)).toBeInTheDocument();
  });

  it('says so when drafting fails, and the card can still be written by hand', async () => {
    const user = userEvent.setup();
    const { app, ai } = seed();
    ai.fail = 502;
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    const draft = await draftCard('flashcard');
    expect(await within(draft).findByText(/Couldn’t draft this card/)).toBeInTheDocument();
    await user.click(within(draft).getByRole('button', { name: 'Edit' }));
    const form = await screen.findByRole('form', { name: 'New flashcard' });
    await user.type(within(form).getByLabelText('Front'), 'Q');
    await user.type(within(form).getByLabelText('Back'), 'A');
    await user.click(within(form).getByRole('button', { name: 'Add card' }));

    await waitFor(() => expect(app.stored('n1')?.flashcard).toEqual({ front: 'Q', back: 'A', hint: '' }));
  });

  it('is not asked for while the note on screen has fewer than three words', async () => {
    const user = userEvent.setup();
    const { ai } = seed({ content: 'Organelles.' });
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    const form = await screen.findByRole('form', { name: 'New flashcard' });
    expect(within(form).queryByRole('button', { name: 'Redraft' })).toBeNull();
    expect(within(form).getByLabelText('Front')).toHaveValue('');
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(ai.sent).toEqual([]);

    await typeInNote(user, ' Two membranes.');
    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));

    expect(await within(await draftCard('flashcard')).findByText(flashcard.front)).toBeInTheDocument();
    expect(ai.sent).toMatchObject([{ kind: 'flashcard', content: 'Organelles. Two membranes.' }]);
  });
});

describe('a written card', () => {
  it('offers Redraft on Edit, asking nothing until it is clicked, and Cancel keeps the card as it was', async () => {
    const user = userEvent.setup();
    const { app, ai } = seed({ flashcard: written });
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Edit flashcard' }));
    let form = await screen.findByRole('form', { name: 'Edit flashcard' });
    expect(within(form).getByLabelText('Front')).toHaveValue(written.front);
    expect(ai.sent).toEqual([]);
    await user.click(within(form).getByRole('button', { name: 'Redraft' }));
    await waitFor(() => expect(within(form).getByLabelText('Front')).toHaveValue(flashcard.front));
    expect(app.stored('n1')?.flashcard).toEqual(written);
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));

    expect(within(panel).getByText(written.front)).toBeInTheDocument();
    expect(app.stored('n1')?.flashcard).toEqual(written);

    await user.click(within(panel).getByRole('button', { name: 'Edit flashcard' }));
    form = await screen.findByRole('form', { name: 'Edit flashcard' });
    await user.click(within(form).getByRole('button', { name: 'Redraft' }));
    await waitFor(() => expect(within(form).getByLabelText('Front')).toHaveValue(flashcard.front));
    await user.click(within(form).getByRole('button', { name: 'Save card' }));

    await waitFor(() => expect(app.stored('n1')?.flashcard).toEqual(flashcard));
    expect(ai.sent.map((sent) => sent.kind)).toEqual(['flashcard', 'flashcard']);
  });
});

describe('a new note', () => {
  it('gets card drafts from the note on screen too', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const ai = fakeAi(app.firebase, { flashcard: () => flashcard });
    const { router } = app.open('/notes/new');

    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Mitochondria');
    await typeInNote(user, 'They have two membranes.');
    const panel = await details();
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Add flashcard' })).toBeEnabled());
    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    const draft = await draftCard('flashcard');
    await within(draft).findByText(flashcard.front);
    await user.click(within(draft).getByRole('button', { name: 'Add card' }));

    const id = router.state.location.pathname.split('/').pop()!;
    await waitFor(() => expect(app.stored(id)?.flashcard).toEqual(flashcard));
    expect(ai.sent.filter((sent) => sent.kind === 'flashcard')).toMatchObject([
      { title: 'Mitochondria', content: 'They have two membranes.' },
    ]);
  });
});

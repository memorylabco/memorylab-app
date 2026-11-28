import { deckSwatches } from '@memorylab/core';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { deckApp } from './test/deckApp';

const [orange, , green] = deckSwatches;
const day = 86_400_000;

type App = ReturnType<typeof deckApp>;
type User = ReturnType<typeof userEvent.setup>;

const sidebar = () => screen.getByRole('navigation', { name: 'Main' });
const main = () => screen.getByRole('main');
const options = () => screen.findByRole('dialog', { name: 'Deck options' });
const heading = () => screen.findByRole('heading', { level: 1 });

const dueYesterday = () => ({ reviewData: { repetitions: 2, nextReviewDate: new Date(Date.now() - day).toISOString() } });

function counts() {
  const region = screen.getByRole('region', { name: 'Counts' });
  const terms = within(region).getAllByRole('term').map((term) => term.textContent);
  const values = within(region).getAllByRole('definition').map((value) => value.textContent);
  return Object.fromEntries(terms.map((term, i) => [term, values[i]]));
}

/** The decks in the sidebar's group for a topic path, by title. */
function sidebarDecks(path: string) {
  const topic = within(sidebar()).queryByRole('button', { name: path });
  if (!topic) return [];
  return within(topic.closest('li')!)
    .getAllByRole('link')
    .map((link) => link.querySelector('.sidebar-ellipsis')!.textContent);
}

const reviseCount = () => within(sidebar()).getByRole('link', { name: /^Revise/ }).textContent;

async function openOptions(app: App, user: User, deckId: string) {
  const view = app.open(`/decks/${deckId}`);
  await heading();
  await user.click(within(main()).getByRole('button', { name: 'Deck options' }));
  return { ...view, dialog: await options() };
}

/** A deck of `count` notes, each with a flashcard and a review date, as a sync left them. */
function fullDeck(app: App, count: number) {
  const deck = app.deck('Cell Biology', { customization: { color: orange.hex } });
  const notes = Array.from({ length: count }, (_, i) =>
    app.note({
      id: `n${i + 1}`,
      title: `Note ${i + 1}`,
      topicId: deck,
      flashcard: { front: `Front ${i + 1}`, back: 'Back' },
      reviewData: { repetitions: 3, nextReviewDate: new Date(Date.now() + (i + 1) * day).toISOString() },
    }),
  );
  const archived = app.note({ id: 'shelved', title: 'Shelved', topicId: deck, isArchived: true });
  app.synced();
  return { deck, notes, archived };
}

async function askDelete(user: User) {
  await user.click(within(await options()).getByRole('button', { name: 'Delete deck…' }));
  return screen.findByRole('alertdialog', { name: 'Delete Cell Biology?' });
}

describe('Deck options', () => {
  it('opens from the deck’s button, showing its colour and topic', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const biology = app.topic('Biology');
    const cells = app.deck('Cell Biology', { topicId: biology, customization: { color: green.hex } });
    const { dialog } = await openOptions(app, user, cells);

    expect(within(dialog).getByRole('radio', { name: 'Green' })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).getByRole('button', { name: /^Move to topic/ })).toHaveTextContent('Biology');
    for (const name of ['Rename', 'Archive deck', 'Delete deck…']) {
      expect(within(dialog).getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('renames the deck, and the sidebar, the deck screen and Home show the new name at once', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const cells = app.deck('Cell Biology');
    app.note({ topicId: cells, ...dueYesterday() });
    const { dialog } = await openOptions(app, user, cells);

    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    const name = within(dialog).getByRole('textbox', { name: 'Deck name' });
    await user.clear(name);
    await user.type(name, 'Cells{Enter}');

    await waitFor(() => expect(within(main()).getByRole('heading', { level: 1 })).toHaveTextContent('Cells'));
    expect(sidebarDecks('Ungrouped')).toEqual(['Cells']);
    expect(app.stored(cells)?.title).toBe('Cells');
    expect(app.row(cells)?.pendingPush).toBe(true);
    await user.click(within(sidebar()).getByRole('link', { name: 'Home' }));
    expect(await within(await screen.findByRole('region', { name: 'Up next' })).findByText('Cells')).toBeInTheDocument();
  });

  it('saves no empty name', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const cells = app.deck('Cell Biology');
    const { dialog } = await openOptions(app, user, cells);

    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await user.clear(within(dialog).getByRole('textbox', { name: 'Deck name' }));

    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('changes the colour, keeping what another app stored beside it, and the sidebar shows it at once', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const cells = app.deck('Cell Biology', { customization: { color: orange.hex, icon: 'flask' } });
    const { dialog } = await openOptions(app, user, cells);

    await user.click(within(dialog).getByRole('radio', { name: 'Green' }));

    await waitFor(() => expect(within(sidebar()).getByTestId('deck-swatch')).toHaveStyle({ backgroundColor: green.hex }));
    expect(app.stored(cells)?.customization).toEqual({ color: green.hex, icon: 'flask' });
  });

  it('moves the deck to a topic, a new topic or none, and the sidebar and deck screen show it at once', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const languages = app.topic('Languages');
    const spanish = app.topic('Spanish', { parentId: languages });
    const verbs = app.deck('Verbs');
    const { dialog } = await openOptions(app, user, verbs);

    await user.click(within(dialog).getByRole('button', { name: /^Move to topic/ }));
    expect(within(dialog).getAllByRole('button', { name: /./ }).map((button) => button.textContent)).toEqual(
      expect.arrayContaining(['No topic', 'Languages', 'Languages › Spanish']),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Languages › Spanish' }));

    await waitFor(() => expect(sidebarDecks('Languages › Spanish')).toEqual(['Verbs']));
    expect(within(main()).getByText('Languages › Spanish')).toBeInTheDocument();
    expect(app.stored(verbs)?.topicId).toBe(spanish);

    await user.click(within(dialog).getByRole('button', { name: /^Move to topic/ }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Or a new topic' }), 'Grammar');
    await user.click(within(dialog).getByRole('button', { name: 'Move' }));

    await waitFor(() => expect(sidebarDecks('Grammar')).toEqual(['Verbs']));
    const grammar = app.all('topic').find((topic) => topic.title === 'Grammar')!;
    expect(grammar.parentId).toBeUndefined();
    expect(app.stored(verbs)?.topicId).toBe(grammar.id);

    await user.click(within(dialog).getByRole('button', { name: /^Move to topic/ }));
    await user.click(within(dialog).getByRole('button', { name: 'No topic' }));

    await waitFor(() => expect(sidebarDecks('Ungrouped')).toEqual(['Verbs']));
    expect(app.stored(verbs)?.topicId).toBeNull();
  });

  it('says so when a change can’t be saved, and leaves the deck as it was', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const cells = app.deck('Cell Biology');
    const { dialog } = await openOptions(app, user, cells);
    app.refuseNext('renameDeck');

    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Deck name' }), ' II{Enter}');

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Memory Lab couldn’t change Cell Biology. Try again.');
    expect(app.stored(cells)?.title).toBe('Cell Biology');
  });
});

describe('archiving a deck', () => {
  it('takes its notes out of Revise and the due counts, and Undo puts back exactly that', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const cells = app.deck('Cell Biology');
    const verbs = app.deck('Verbs');
    for (let i = 0; i < 3; i++) app.note({ topicId: cells, ...dueYesterday() });
    for (let i = 0; i < 2; i++) app.note({ topicId: verbs, ...dueYesterday() });
    const { dialog } = await openOptions(app, user, cells);
    await waitFor(() => expect(reviseCount()).toBe('Revise 5 due'));
    expect(counts()['Due today']).toBe('3');
    expect(sidebarDecks('Ungrouped')).toEqual(['Cell Biology', 'Verbs']);

    await user.click(within(dialog).getByRole('button', { name: 'Archive deck' }));

    expect(await screen.findByText('Cell Biology archived. It won’t come up in revision.')).toBeInTheDocument();
    await waitFor(() => expect(reviseCount()).toBe('Revise 2 due'));
    expect(counts()['Due today']).toBe('0');
    expect(sidebarDecks('Ungrouped')).toEqual(['Verbs']);
    expect(within(main()).getByText(/This deck is archived/)).toBeInTheDocument();
    expect(app.stored(cells)?.isArchived).toBe(true);
    expect(app.row(cells)?.pendingPush).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(reviseCount()).toBe('Revise 5 due'));
    expect(counts()['Due today']).toBe('3');
    expect(sidebarDecks('Ungrouped')).toEqual(['Cell Biology', 'Verbs']);
    expect(app.stored(cells)?.isArchived).toBe(false);
  });

  it('restores an archived deck from its options', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const cells = app.deck('Cell Biology', { isArchived: true });
    const { dialog } = await openOptions(app, user, cells);

    await user.click(within(dialog).getByRole('button', { name: 'Restore deck' }));

    await waitFor(() => expect(sidebarDecks('Ungrouped')).toEqual(['Cell Biology']));
    expect(app.stored(cells)?.isArchived).toBe(false);
  });

  it('is offered instead of deleting', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const { deck } = fullDeck(app, 2);
    await openOptions(app, user, deck);
    const alert = await askDelete(user);

    await user.click(within(alert).getByRole('button', { name: 'Archive instead' }));

    await waitFor(() => expect(app.stored(deck)?.isArchived).toBe(true));
    expect(app.row(deck)?.document._deleted).toBe(false);
    expect(await screen.findByText('Cell Biology archived. It won’t come up in revision.')).toBeInTheDocument();
  });
});

describe('deleting a deck', () => {
  it('keeps its notes by default, moving all 500 to Ungrouped with their cards and revision dates, marked to send', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const { deck, notes, archived } = fullDeck(app, 500);
    const before = new Map(notes.map((id) => [id, app.stored(id)!]));
    const { path } = await openOptions(app, user, deck);
    const alert = await askDelete(user);

    expect(within(alert).getByText('What happens to its 500 notes?')).toBeInTheDocument();
    expect(within(alert).getByRole('radio', { name: 'Keep them' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(alert).getByRole('button', { name: 'Delete deck' }));

    await waitFor(() => expect(path()).toBe('/notes?filter=ungrouped'));
    expect(await screen.findByText('Cell Biology deleted. Its 500 notes are in Ungrouped.')).toBeInTheDocument();
    expect(app.row(deck)).toMatchObject({ document: { _deleted: true }, pendingPush: true });
    for (const id of [...notes, archived]) {
      const { document, pendingPush } = app.row(id)!;
      expect(document._deleted).toBe(false);
      expect(document.topicId).toBeNull();
      expect(pendingPush).toBe(true);
    }
    for (const id of notes) {
      expect(app.stored(id)).toMatchObject({ flashcard: before.get(id)!.flashcard, reviewData: before.get(id)!.reviewData });
    }
  });

  it('deletes all 500 of its notes too when asked, saying so on the button, and keeps archived ones in Ungrouped', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const { deck, notes, archived } = fullDeck(app, 500);
    const { path } = await openOptions(app, user, deck);
    const alert = await askDelete(user);

    await user.click(within(alert).getByRole('radio', { name: 'Delete them too' }));
    expect(within(alert).queryByRole('button', { name: 'Delete deck' })).not.toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Delete deck and notes' }));

    await waitFor(() => expect(path()).toBe('/notes'));
    expect(await screen.findByText('Cell Biology and its 500 notes deleted.')).toBeInTheDocument();
    expect(app.row(deck)).toMatchObject({ document: { _deleted: true }, pendingPush: true });
    for (const id of notes) expect(app.row(id)).toMatchObject({ document: { _deleted: true }, pendingPush: true });
    expect(app.row(archived)).toMatchObject({ document: { _deleted: false, topicId: null }, pendingPush: true });
  });

  it('keeps the choice it is carrying out while the delete runs', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const { deck } = fullDeck(app, 3);
    await openOptions(app, user, deck);
    const alert = await askDelete(user);
    const release = app.hold();

    await user.click(within(alert).getByRole('radio', { name: 'Delete them too' }));
    await user.click(within(alert).getByRole('button', { name: 'Delete deck and notes' }));
    await user.click(within(alert).getByRole('radio', { name: 'Keep them' }));

    expect(within(alert).getByRole('radio', { name: 'Delete them too' })).toHaveAttribute('aria-checked', 'true');
    expect(within(alert).getByRole('button', { name: 'Delete deck and notes' })).toBeInTheDocument();
    release();

    await waitFor(() => expect(app.row('n1')?.document._deleted).toBe(true));
  });

  it.each([
    ['Cancel', async (user: User, alert: HTMLElement) => user.click(within(alert).getByRole('button', { name: 'Cancel' }))],
    [
      'Archive instead and Undo',
      async (user: User, alert: HTMLElement) => {
        await user.click(within(alert).getByRole('button', { name: 'Archive instead' }));
        await user.click(await screen.findByRole('button', { name: 'Undo' }));
      },
    ],
  ])('asks afresh after %s, with Keep them chosen again', async (_how, leave) => {
    const user = userEvent.setup();
    const app = deckApp();
    const { deck } = fullDeck(app, 2);
    await openOptions(app, user, deck);
    const alert = await askDelete(user);
    await user.click(within(alert).getByRole('radio', { name: 'Delete them too' }));
    await leave(user, alert);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await waitFor(() => expect(app.stored(deck)?.isArchived).not.toBe(true));

    await user.click(within(main()).getByRole('button', { name: 'Deck options' }));
    const again = await askDelete(user);

    expect(within(again).getByRole('radio', { name: 'Keep them' })).toHaveAttribute('aria-checked', 'true');
    expect(within(again).getByRole('button', { name: 'Delete deck' })).toBeInTheDocument();
  });

  it.each([
    ['Keep them', 'Delete deck'],
    ['Delete them too', 'Delete deck and notes'],
  ])('changes nothing when it fails part way, choosing %s', async (choice, button) => {
    const user = userEvent.setup();
    const app = deckApp();
    const { deck, notes } = fullDeck(app, 500);
    app.failOn('n250');
    const { path } = await openOptions(app, user, deck);
    const alert = await askDelete(user);

    await user.click(within(alert).getByRole('radio', { name: choice }));
    await user.click(within(alert).getByRole('button', { name: button }));

    expect(await within(alert).findByRole('alert')).toHaveTextContent('Memory Lab couldn’t delete Cell Biology. Nothing was changed. Try again.');
    expect(path()).toBe(`/decks/${deck}`);
    expect(app.row(deck)).toMatchObject({ document: { _deleted: false }, pendingPush: false });
    for (const id of notes) expect(app.row(id)).toMatchObject({ document: { _deleted: false, topicId: deck }, pendingPush: false });
  });

  it('goes to All notes without first showing that the deck was deleted, keeping the dialog until it does', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const { deck } = fullDeck(app, 3);
    const { path } = await openOptions(app, user, deck);
    const alert = await askDelete(user);
    app.holdReplies();

    await user.click(within(alert).getByRole('button', { name: 'Delete deck' }));
    // The open dialog hides the sidebar from roles, so its read is seen in its text.
    await waitFor(() => expect(document.querySelector('nav[aria-label="Main"]')).not.toHaveTextContent('Cell Biology'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText('This deck was deleted')).not.toBeInTheDocument();
    expect(screen.getByRole('alertdialog', { name: 'Delete Cell Biology?' })).toBeInTheDocument();
    app.releaseReply();

    await waitFor(() => expect(path()).toBe('/notes?filter=ungrouped'));
  });
});

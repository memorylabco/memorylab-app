import { saveConnection } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { deckApp } from '../decks/test/deckApp';

let app: ReturnType<typeof deckApp>;

beforeEach(() => {
  app = deckApp();
});

const back = (view: ReturnType<typeof app.open>) => act(() => view.router.navigate(-1));
const sidebar = () => within(screen.getByRole('navigation', { name: 'Main' }));

/** The titles of the notes in the screen's table. */
const listed = () =>
  within(screen.getByRole('table', { name: 'Notes' }))
    .queryAllByRole('link')
    .map((link) => link.textContent);

const noteOpen = () => screen.findByRole('textbox', { name: 'Title' });

describe('going back to All notes', () => {
  const field = () => screen.findByRole('searchbox', { name: 'Filter notes' });

  beforeEach(() => {
    app.note({ id: 'spaced', title: 'Spaced repetition', content: '' });
    app.note({ id: 'other', title: 'Sleep', content: '' });
  });

  async function openFiltered() {
    const user = userEvent.setup();
    const view = app.open('/notes');
    await user.type(await field(), 'spaced');
    await waitFor(() => expect(listed()).toEqual(['Spaced repetition']));
    return { user, view };
  }

  it('keeps the text it was filtered by', async () => {
    const { user, view } = await openFiltered();
    await user.click(screen.getByRole('link', { name: /^Spaced repetition/ }));
    await noteOpen();

    await back(view);

    expect(await field()).toHaveValue('spaced');
    await waitFor(() => expect(listed()).toEqual(['Spaced repetition']));
  });

  it('keeps the text after a filter tab is chosen too', async () => {
    const { user, view } = await openFiltered();
    await user.click(screen.getByRole('tab', { name: /^No cards/ }));
    expect(await field()).toHaveValue('spaced');
    await user.click(screen.getByRole('link', { name: /^Spaced repetition/ }));
    await noteOpen();

    await back(view);

    expect(view.path()).toBe('/notes?filter=no-cards');
    expect(await field()).toHaveValue('spaced');
  });

  it('starts fresh from the sidebar, and still keeps the text for going back', async () => {
    const { user, view } = await openFiltered();
    await user.click(screen.getByRole('link', { name: /^Spaced repetition/ }));
    await noteOpen();

    await user.click(sidebar().getByRole('link', { name: /^All notes/ }));
    expect(await field()).toHaveValue('');
    await waitFor(() => expect(listed()).toHaveLength(2));

    await back(view);
    await noteOpen();
    await back(view);
    expect(await field()).toHaveValue('spaced');
  });

  it('starts fresh from the sidebar while All notes is open', async () => {
    const { user } = await openFiltered();

    await user.click(sidebar().getByRole('link', { name: /^All notes/ }));

    expect(await field()).toHaveValue('');
    await waitFor(() => expect(listed()).toHaveLength(2));
  });

  it('never lists the other notes before those the text holds', async () => {
    const { user, view } = await openFiltered();
    await user.click(screen.getByRole('link', { name: /^Spaced repetition/ }));
    await noteOpen();
    const release = app.holdReads('noteIdsMatching');

    await back(view);
    await field();
    await waitFor(() => expect(release.waiting()).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.queryByRole('link', { name: /^Sleep/ })).not.toBeInTheDocument();
    release();
    await waitFor(() => expect(listed()).toEqual(['Spaced repetition']));
  });

  it('never lists the other notes on going back to it from a fresh visit to it', async () => {
    const { user, view } = await openFiltered();
    await user.click(screen.getByRole('tab', { name: /^No cards/ }));
    await user.click(sidebar().getByRole('link', { name: /^All notes/ }));
    expect(view.path()).toBe('/notes');
    await waitFor(() => expect(listed()).toHaveLength(2));
    const release = app.holdReads('noteIdsMatching');

    await back(view);
    expect(await field()).toHaveValue('spaced');
    await waitFor(() => expect(release.waiting()).toBeGreaterThan(0));

    expect(screen.queryByRole('link', { name: /^Sleep/ })).not.toBeInTheDocument();
    release();
    await waitFor(() => expect(listed()).toEqual(['Spaced repetition']));
  });

  it('keeps nothing for the next account to sign in', async () => {
    const { user, view } = await openFiltered();
    await user.click(screen.getByRole('link', { name: /^Spaced repetition/ }));
    await noteOpen();

    await act(() => app.firebase.signOut());
    await waitFor(() => expect(view.path()).toBe('/login'));
    await act(() => app.firebase.signInWithCustomToken(app.firebase.issueCustomToken('grace@example.com')));
    await waitFor(() => expect(view.path()).toBe('/notes/spaced'));
    await back(view);

    expect(view.path()).toBe('/notes');
    expect(await field()).toHaveValue('');
  });

  it('keeps nothing for another account signed in over this one', async () => {
    const { user, view } = await openFiltered();
    await user.click(screen.getByRole('link', { name: /^Spaced repetition/ }));
    await noteOpen();

    await act(() => app.firebase.signInWithCustomToken(app.firebase.issueCustomToken('grace@example.com')));
    await back(view);

    expect(view.path()).toBe('/notes');
    expect(await field()).toHaveValue('');
  });

  it('forgets the text on screen when another account is signed in over this one', async () => {
    await openFiltered();

    await act(() => app.firebase.signInWithCustomToken(app.firebase.issueCustomToken('grace@example.com')));

    await waitFor(async () => expect(await field()).toHaveValue(''));
  });
});

describe('going back to a deck', () => {
  it('keeps its search and its filter', async () => {
    const user = userEvent.setup();
    const deck = app.deck('Cell Biology');
    app.note({ title: 'Mitochondria', content: '', topicId: deck });
    app.note({ title: 'Mitosis', content: '', topicId: deck, flashcard: { front: 'Q', back: 'A' } });
    app.note({ title: 'Ribosomes', content: '', topicId: deck });
    const view = app.open(`/decks/${deck}`);
    await user.type(await screen.findByRole('searchbox', { name: 'Search this deck' }), 'mito');
    await user.click(screen.getByRole('tab', { name: /^No cards/ }));
    await waitFor(() => expect(listed()).toEqual(['Mitochondria']));
    await user.click(screen.getByRole('link', { name: 'Mitochondria' }));
    await noteOpen();

    await back(view);

    expect(await screen.findByRole('searchbox', { name: 'Search this deck' })).toHaveValue('mito');
    expect(screen.getByRole('tab', { name: /^No cards/ })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(listed()).toEqual(['Mitochondria']));
  });
});

describe('going back to Connections', () => {
  const graph = () => within(screen.getByRole('list', { name: 'Notes in the graph' }));
  const shown = () => graph().queryAllByRole('button').map((button) => button.textContent);

  it('keeps the note searched for, the deck chosen and Show orphans, and starts fresh from the sidebar', async () => {
    const user = userEvent.setup();
    const deck = app.deck('Cell Biology');
    const krebs = app.note({ title: 'Krebs cycle', topicId: deck });
    const mitochondria = app.note({ title: 'Mitochondria', topicId: deck });
    app.note({ title: 'Krebs, the man', topicId: deck });
    app.note({ title: 'Krebs elsewhere' });
    saveConnection(app.db, app.userId, { fromNoteId: krebs, toNoteId: mitochondria });
    const view = app.open('/connections');
    await user.type(await screen.findByRole('searchbox', { name: 'Find a note' }), 'krebs');
    await user.click(screen.getByRole('switch', { name: 'Show orphans' }));
    await user.click(screen.getByRole('combobox', { name: 'Topic or deck' }));
    await user.click(await screen.findByRole('option', { name: 'Cell Biology' }));
    await waitFor(() => expect(shown().sort()).toEqual(['Krebs cycle', 'Mitochondria']));
    await user.click(graph().getByRole('button', { name: 'Krebs cycle' }));
    await noteOpen();

    await back(view);

    expect(await screen.findByRole('searchbox', { name: 'Find a note' })).toHaveValue('krebs');
    expect(screen.getByRole('switch', { name: 'Show orphans' })).not.toBeChecked();
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Topic or deck' })).toHaveTextContent('Cell Biology'));
    await waitFor(() => expect(shown().sort()).toEqual(['Krebs cycle', 'Mitochondria']));

    await user.click(sidebar().getByRole('link', { name: 'Connections' }));

    expect(await screen.findByRole('searchbox', { name: 'Find a note' })).toHaveValue('');
    expect(screen.getByRole('switch', { name: 'Show orphans' })).toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Topic or deck' })).toHaveTextContent('All notes');
    await waitFor(() => expect(shown()).toHaveLength(4));
  });
});

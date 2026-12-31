import { deckSwatches } from '@memorylab/core';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { typedText } from '../update/typedText';
import { deckApp } from './test/deckApp';

const [, , , blue] = deckSwatches;

type App = ReturnType<typeof deckApp>;
type User = ReturnType<typeof userEvent.setup>;

const sidebar = () => screen.getByRole('navigation', { name: 'Main' });
const dialog = () => screen.findByRole('dialog', { name: 'New deck' });

async function openNewDeck(app: App, user: User) {
  const view = app.open('/');
  // The frame opens once storage says the first sync has finished.
  await screen.findByRole('navigation', { name: 'Main' });
  await user.click(within(sidebar()).getByRole('button', { name: 'New deck' }));
  return { ...view, dialog: await dialog() };
}

async function pickTopic(user: User, label: string) {
  await user.click(screen.getByRole('combobox', { name: 'Topic' }));
  await user.click(await screen.findByRole('option', { name: label }));
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
}

/** The decks in the sidebar's group for a topic path, by title. */
function sidebarDecks(path: string) {
  const topic = within(sidebar()).getByRole('button', { name: path });
  return within(topic.closest('li')!)
    .getAllByRole('link')
    .map((link) => link.textContent);
}

const decks = (app: App) => app.all('deck').filter((deck) => !deck._deleted);

describe('New deck', () => {
  it('creates a deck with its name, topic and colour, opens it, and lists it in the sidebar at once', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const biology = app.topic('Biology');
    app.deck('Genetics', { topicId: biology });
    const { path } = await openNewDeck(app, user);

    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sleep');
    await pickTopic(user, 'Biology');
    await user.click(screen.getByRole('radio', { name: 'Blue' }));
    expect(within(await dialog()).getByText(/in Biology$/)).toHaveTextContent('Sleep in Biology');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Sleep' })).toBeInTheDocument();
    const [created] = decks(app).filter((deck) => deck.title === 'Sleep');
    expect(path()).toBe(`/decks/${created!.id}`);
    expect(created).toMatchObject({ title: 'Sleep', topicId: biology, customization: { color: blue.hex } });
    expect(app.row(created!.id)?.pendingPush).toBe(true);
    expect(sidebarDecks('Biology')).toEqual(['Genetics', 'Sleep']);
    expect(screen.queryByRole('dialog', { name: 'New deck' })).not.toBeInTheDocument();
  });

  it('counts a topic’s name as text to lose while the dialog holds it out of sight, whatever else is saved meanwhile', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    await openNewDeck(app, user);
    await pickTopic(user, 'New topic…');
    await user.type(screen.getByRole('textbox', { name: 'New topic name' }), 'Health');

    await pickTopic(user, 'No topic');
    await act(() => app.storage.write('createNote', app.userId, 'note-1', { title: 'Health', content: '' }));
    expect(typedText()).toBe('lost');

    await pickTopic(user, 'New topic…');
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sleep');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));
    await screen.findByRole('heading', { level: 1, name: 'Sleep' });
    expect(typedText()).toBe('kept');
  });

  it('makes a new topic inline, with no parent, and puts the deck in it', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    app.topic('Biology');
    await openNewDeck(app, user);

    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sleep');
    await pickTopic(user, 'New topic…');
    await user.type(screen.getByRole('textbox', { name: 'New topic name' }), 'Health');
    expect(within(await dialog()).getByText(/in a new topic/)).toHaveTextContent('Sleep in a new topic, Health');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));

    await screen.findByRole('heading', { level: 1, name: 'Sleep' });
    const health = app.all('topic').find((topic) => topic.title === 'Health');
    expect(health).toBeDefined();
    expect(health!.parentId).toBeUndefined();
    expect(app.row(health!.id)?.pendingPush).toBe(true);
    expect(decks(app)).toMatchObject([{ title: 'Sleep', topicId: health!.id }]);
    expect(sidebarDecks('Health')).toEqual(['Sleep']);
  });

  it('puts the deck in the topic you have when the new topic is named as one, in any case', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    const biology = app.topic('Biology');
    await openNewDeck(app, user);

    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sleep');
    await pickTopic(user, 'New topic…');
    await user.type(screen.getByRole('textbox', { name: 'New topic name' }), ' biology ');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));

    await screen.findByRole('heading', { level: 1, name: 'Sleep' });
    expect(app.all('topic')).toHaveLength(1);
    expect(decks(app)).toMatchObject([{ title: 'Sleep', topicId: biology }]);
  });

  it('lists each topic as its path, so a topic another app nested shows its parent first, and can hold the deck', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    app.topic('Medicine');
    const languages = app.topic('Languages');
    const spanish = app.topic('Spanish', { parentId: languages });
    app.topic('Biology');
    await openNewDeck(app, user);

    await user.click(screen.getByRole('combobox', { name: 'Topic' }));
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'No topic',
      'Biology',
      'Languages',
      'Languages › Spanish',
      'Medicine',
      'New topic…',
    ]);
    await user.click(screen.getByRole('option', { name: 'Languages › Spanish' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Verbs');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));

    await screen.findByRole('heading', { level: 1, name: 'Verbs' });
    expect(decks(app)).toMatchObject([{ title: 'Verbs', topicId: spanish }]);
    expect(sidebarDecks('Languages › Spanish')).toEqual(['Verbs']);
  });

  it('creates a deck with no topic, which the sidebar puts in Ungrouped', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    await openNewDeck(app, user);

    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Odds and ends');
    expect(within(await dialog()).getByText(/in no topic/)).toHaveTextContent('Odds and ends in no topic');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));

    await screen.findByRole('heading', { level: 1, name: 'Odds and ends' });
    expect(decks(app)).toHaveLength(1);
    expect(decks(app)[0]!.topicId ?? null).toBeNull();
    expect(sidebarDecks('Ungrouped')).toEqual(['Odds and ends']);
  });

  it('creates one deck when Enter is pressed twice and Create deck clicked while the first is saving', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    await openNewDeck(app, user);
    const release = app.hold();

    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sleep{Enter}{Enter}');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));
    release();

    await screen.findByRole('heading', { level: 1, name: 'Sleep' });
    expect(decks(app)).toHaveLength(1);
  });

  it('stays open while the deck is saving, so closing it can’t lose the deck or a later one', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    await openNewDeck(app, user);
    const release = app.hold();

    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sleep{Enter}');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('dialog', { name: 'New deck' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();
    release();

    await screen.findByRole('heading', { level: 1, name: 'Sleep' });
    expect(decks(app)).toHaveLength(1);
  });

  it('offers Create deck only once the deck, and a new topic, have names', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    await openNewDeck(app, user);
    const create = screen.getByRole('button', { name: 'Create deck' });

    await user.type(screen.getByRole('textbox', { name: 'Name' }), '   ');
    expect(create).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sleep');
    expect(create).toBeEnabled();
    await pickTopic(user, 'New topic…');
    expect(create).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'New topic name' }), 'Health');
    expect(create).toBeEnabled();
  });

  it('says so and keeps what you entered when the deck can’t be saved, and saves it when tried again', async () => {
    const user = userEvent.setup();
    const app = deckApp();
    await openNewDeck(app, user);
    app.refuseNext('createDeck');

    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sleep');
    await pickTopic(user, 'New topic…');
    await user.type(screen.getByRole('textbox', { name: 'New topic name' }), 'Health');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));

    expect(await within(await dialog()).findByRole('alert')).toHaveTextContent('Memory Lab couldn’t create this deck.');
    expect(decks(app)).toHaveLength(0);
    expect(app.all('topic')).toHaveLength(0);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Sleep');

    await user.click(screen.getByRole('button', { name: 'Create deck' }));

    await screen.findByRole('heading', { level: 1, name: 'Sleep' });
    expect(decks(app)).toHaveLength(1);
    expect(app.all('topic')).toHaveLength(1);
  });
});

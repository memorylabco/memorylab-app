import { createNote } from '@memorylab/storage';
import { streamReply } from '@memorylab/agent/test/fakeAiEndpoint';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ai, ask, goOffline, lastSent, openApp, openStudyAi, panel, STREAM } from '../studyAi/test/studyAiApp';

// The panel and the agent load when the panel first opens; compiling them once here keeps that out of each test's time.
beforeAll(async () => {
  await Promise.all([import('../studyAi/StudyAiPanel'), import('../studyAi/session')]);
}, 60_000);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type User = ReturnType<typeof userEvent.setup>;

const search = () => screen.getByRole('dialog', { name: 'Search' });
const options = () => within(search()).queryAllByRole('option');
const askRow = (query: string) => within(search()).getByRole('option', { name: new RegExp(`^Ask Study AI about “${query}”`) });
const asked = () => ai.sent.filter((request) => request.path === STREAM);
const conversation = () => within(panel()).getByRole('log', { name: 'Conversation' });

function openWithNotes() {
  return openApp('/notes', (db, userId) => {
    createNote(db, userId, 'mito', { title: 'Mitochondria', content: 'Cristae fold.', tags: [], topicId: null });
    createNote(db, userId, 'etc', { title: 'Electron transport chain', content: 'In the mitochondria.', tags: [], topicId: null });
  });
}

async function openSearch(user: User) {
  await user.click(await screen.findByRole('button', { name: /^Search/ }));
  return search();
}

async function askFromSearch(user: User, query: string) {
  await openSearch(user);
  await user.keyboard(query);
  await user.click(askRow(query));
}

describe('asking Study AI from the search', () => {
  it('ends the results with a row asking Study AI about the query, once one is typed', async () => {
    openWithNotes();
    const user = userEvent.setup();
    await openSearch(user);
    expect(options()).toEqual([]);

    await user.keyboard('mitochond');

    await within(search()).findByRole('option', { name: /^Electron transport chain/ });
    expect(options().at(-1)).toHaveTextContent('Ask Study AI about “mitochond”');
    expect(within(search()).getByRole('group', { name: 'Ask' })).toContainElement(askRow('mitochond'));
  });

  it('closes the search and asks Study AI the query in a new thread when the row is chosen by Enter', async () => {
    openWithNotes();
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ content: 'Hello.' }));
    await ask(user, 'Hi');
    await within(panel()).findByText('Hello.');
    await openSearch(user);

    ai.reply(STREAM, streamReply({ content: 'They make ATP.' }));
    await user.keyboard('powerhouse');
    await waitFor(() => expect(askRow('powerhouse')).toHaveAttribute('data-highlighted'));
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();
    expect(await within(panel()).findByText('They make ATP.')).toBeInTheDocument();
    expect(within(conversation()).getByText('powerhouse')).toBeInTheDocument();
    expect(within(conversation()).queryByText('Hello.')).not.toBeInTheDocument();
    expect(lastSent().body.messages.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(lastSent().body.messages.at(-1)!.content).toMatch(/^powerhouse/);
  });

  it('opens Study AI and asks the query when the row is clicked, with the panel closed', async () => {
    openWithNotes();
    const user = userEvent.setup();
    await openSearch(user);
    await user.keyboard('  cristae ');

    ai.reply(STREAM, streamReply({ content: 'Folds of the inner membrane.' }));
    await user.click(askRow('cristae'));

    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();
    expect(await within(panel()).findByText('Folds of the inner membrane.', {}, { timeout: 15_000 })).toBeInTheDocument();
    expect(within(conversation()).getByText('cristae')).toBeInTheDocument();
    expect(asked()).toHaveLength(1);
  });

  it('asks only once, though Study AI is closed and opened again', async () => {
    openWithNotes();
    const user = userEvent.setup();
    await openSearch(user);
    await user.keyboard('cristae');
    ai.reply(STREAM, streamReply({ content: 'Folds of the inner membrane.' }));
    await user.click(askRow('cristae'));
    await within(panel()).findByText('Folds of the inner membrane.', {}, { timeout: 15_000 });

    await user.click(within(panel()).getByRole('button', { name: 'Close Study AI' }));
    await openStudyAi(user);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(asked()).toHaveLength(1);
  });

  it('opens no new tab for the row with Cmd+Enter, which is no link', async () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    // jsdom opens no tabs.
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    openWithNotes();
    const user = userEvent.setup();
    await openSearch(user);
    await user.keyboard('powerhouse');
    await waitFor(() => expect(askRow('powerhouse')).toHaveAttribute('data-highlighted'));

    await user.keyboard('{Meta>}{Enter}{/Meta}');

    expect(askRow('powerhouse')).not.toHaveAttribute('href');
    expect(opened).not.toHaveBeenCalled();
    expect(search()).toBeInTheDocument();
    expect(asked()).toEqual([]);
  });

  it('sends nothing when Study AI is closed while an earlier question is still starting', async () => {
    const { hold } = openWithNotes();
    const user = userEvent.setup();
    await openStudyAi(user);
    const release = hold();
    await ask(user, 'First');
    await askFromSearch(user, 'Second');

    await user.click(within(panel()).getByRole('button', { name: 'Close Study AI' }));
    release();
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(asked()).toEqual([]);
  });

  it('sends nothing when another thread is started while an earlier question is still starting', async () => {
    const { hold } = openWithNotes();
    const user = userEvent.setup();
    await openStudyAi(user);
    const release = hold();
    await ask(user, 'First');
    await askFromSearch(user, 'Second');

    await user.click(within(panel()).getByRole('button', { name: 'Start a new thread' }));
    release();
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(asked()).toEqual([]);
  });

  it('asks only the later of two questions from the search made while an earlier one is still starting', async () => {
    const { hold } = openWithNotes();
    const user = userEvent.setup();
    await openStudyAi(user);
    const release = hold();
    await ask(user, 'First');
    await askFromSearch(user, 'Second');
    await askFromSearch(user, 'Third');

    ai.reply(STREAM, streamReply({ content: 'Answering the third.' }));
    release();

    expect(await within(panel()).findByText('Answering the third.')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(asked()).toHaveLength(1);
    expect(lastSent().body.messages.at(-1)!.content).toMatch(/^Third/);
  });

  it('says offline that Study AI needs a connection, and sends nothing when the row is chosen', async () => {
    openWithNotes();
    const user = userEvent.setup();
    goOffline();
    await openSearch(user);

    await user.keyboard('powerhouse');
    const row = askRow('powerhouse');
    expect(row).toHaveTextContent('Study AI needs a connection');
    await user.click(row);
    await user.keyboard('{Enter}');

    expect(search()).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Study AI' })).not.toBeInTheDocument();
    expect(asked()).toEqual([]);
  });
});

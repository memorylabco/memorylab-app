import { allNotes, createDocument, deleteDocument, settings } from '@memorylab/storage';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revisionApp } from '../revision/test/revisionApp';
import { settingsApp } from '../settings/test/settingsApp';
import { fakeAi } from '../suggestions/test/fakeCaptureSuggest';
import { putCaretAtEnd } from '../test/caret';
import { studyAiLoaded } from '../test/studyAiLoaded';

type User = ReturnType<typeof userEvent.setup>;

/** An account with a deck and two notes, whose person said no to AI on the phone unless `useAi` says otherwise. */
function seed(useAi: boolean | 'never asked' = false, app = revisionApp()) {
  app.settings({ aiMode: 'copilot', ...(useAi === 'never asked' ? {} : { useAi }) });
  const cells = app.deck('Cell Biology');
  const krebs = app.note({ title: 'Krebs cycle', content: 'Runs in the matrix.' });
  const atp = app.note({ title: 'ATP yield', content: 'Roughly 30 ATP.', topicId: cells });
  const ai = fakeAi(app.firebase, { deck: () => cells, related: () => [krebs] });
  return { app, ai, krebs, atp, cells };
}

const turnOn = (user: User, place: HTMLElement) => user.click(within(place).getByRole('button', { name: 'Turn on AI' }));

const pause = () => act(() => vi.advanceTimersByTimeAsync(3000));

async function writeNote(user: User) {
  await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Mitochondria');
  const body = await screen.findByRole('textbox', { name: 'Note' });
  await user.click(body);
  putCaretAtEnd(body.lastElementChild ?? body);
  await user.keyboard('Mitochondria have two membranes and cristae.');
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

describe('Web v2 for someone who said no to AI on the phone', () => {
  it('sends a new note nowhere, and says why it suggests nothing, until AI is turned on', async () => {
    const user = setup();
    const { app, ai } = seed();
    app.open('/notes/new');
    await writeNote(user);
    await pause();

    const details = await screen.findByRole('complementary', { name: 'Note details' });
    expect(within(details).getByText('AI is off, so it suggests nothing for your notes.')).toBeInTheDocument();
    expect([ai.sent, ai.related]).toEqual([[], []]);

    await turnOn(user, details);
    await pause();

    expect(await within(details).findByRole('group', { name: 'Add to Cell Biology?' })).toBeInTheDocument();
    expect(settings(app.db, app.userId)).toMatchObject({ useAi: true });
  });

  it('has Study AI say it is off, and take a question once AI is turned on', async () => {
    const user = setup();
    const { app } = seed();
    app.open('/');
    await user.click(await screen.findByRole('button', { name: 'Open Study AI' }));
    await studyAiLoaded();
    const panel = screen.getByRole('complementary', { name: 'Study AI' });

    expect(await within(panel).findByRole('heading', { name: 'AI is off' })).toBeInTheDocument();
    expect(within(panel).getByRole('textbox', { name: 'Ask Study AI' })).toBeDisabled();

    await turnOn(user, panel);

    await waitFor(() => expect(within(panel).getByRole('textbox', { name: 'Ask Study AI' })).toBeEnabled());
  });

  it('has Study AI list the earlier conversations, which can still be read', async () => {
    const user = setup();
    const { app } = seed();
    createDocument(app.db, { id: 't1', userId: app.userId, contentType: 'thread', name: 'The Krebs cycle' });
    app.open('/');
    await user.click(await screen.findByRole('button', { name: 'Open Study AI' }));
    await studyAiLoaded();

    const panel = screen.getByRole('complementary', { name: 'Study AI' });
    expect(await within(panel).findByRole('button', { name: /^The Krebs cycle/ })).toBeInTheDocument();
  });

  it('promises no AI for ungrouped notes on Home, nor on an empty Connections', async () => {
    const { app } = seed();
    const { router } = app.open('/');
    expect(await screen.findByText('1 note isn’t in a deck yet')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Pick a deck for each one.')).toBeInTheDocument());

    for (const note of allNotes(app.db, app.userId)) deleteDocument(app.db, app.userId, note.id);
    await act(() => router.navigate('/connections'));

    expect(await screen.findByText('Your notes and the links between them show here.')).toBeInTheDocument();
  });

  it('offers no quiz on a note or a deck', async () => {
    const { app, atp, cells } = seed();
    const { router } = app.open(`/notes/${atp}`);
    await screen.findByText('AI is off, so it suggests nothing for your notes.');
    expect(screen.queryByRole('button', { name: 'Quiz me' })).toBeNull();

    await act(() => router.navigate(`/decks/${cells}`));

    await screen.findByRole('heading', { name: 'Cell Biology' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Quiz me' })).toBeNull());
  });

  it('suggests no decks for ungrouped notes, and says why', async () => {
    const { app, ai } = seed();
    app.open('/notes?filter=ungrouped');

    expect(await screen.findByText(/AI is off, so it suggests no decks/)).toBeInTheDocument();
    await pause();
    expect([ai.sent, ai.related]).toEqual([[], []]);
  });

  it('says why no related notes show as a note is linked', async () => {
    const user = setup();
    const { app, ai, atp } = seed();
    app.open(`/notes/${atp}`);
    const body = await screen.findByRole('textbox', { name: 'Note' });
    await user.click(body);
    putCaretAtEnd(body.lastElementChild ?? body);
    await user.keyboard(' [[[[kreb');

    expect(await screen.findByText('AI is off, so related notes are too.')).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'Krebs cycle' })).toBeInTheDocument();
    expect([ai.sent, ai.related]).toEqual([[], []]);
  });

  it('offers to extract no notes from a page, and says why', async () => {
    const { app } = seed();
    app.open(`/pages/${createDocument(app.db, { id: 'cells', userId: app.userId, contentType: 'page', title: 'Cells', content: '' }).id}`);

    const notes = await screen.findByRole('complementary', { name: 'Notes from this page' });

    expect(await within(notes).findByText('AI is off, so it can’t extract notes.')).toBeInTheDocument();
    expect(within(notes).getByRole('button', { name: 'Extract from the whole page' })).toBeDisabled();
  });

  it('has a switch in Settings, which hides how AI files new notes while off', async () => {
    const user = setup();
    const { app } = seed(false, settingsApp());
    app.open('/settings?tab=ai');
    const toggle = await screen.findByRole('switch', { name: 'Use AI' });
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(screen.queryByRole('radiogroup', { name: 'AI for new notes' })).toBeNull();

    await user.click(toggle);

    expect(await screen.findByRole('radiogroup', { name: 'AI for new notes' })).toBeInTheDocument();
    await waitFor(() => expect(settings(app.db, app.userId)).toMatchObject({ useAi: true, aiMode: 'copilot' }));
  });
});

it('Settings shows AI as on for someone never asked', async () => {
  const { app } = seed('never asked', settingsApp());
  app.open('/settings?tab=ai');

  await waitFor(() => expect(screen.getByRole('switch', { name: 'Use AI' })).toBeChecked());
  expect(screen.getByRole('radiogroup', { name: 'AI for new notes' })).toBeInTheDocument();
});

it('stops a suggestion asked for just before AI was turned off elsewhere', async () => {
  const user = setup();
  const { app, ai } = seed(true);
  app.open('/notes/new');
  await writeNote(user);
  // The screen reads settings again only after a write it is told of.
  app.settings({ useAi: false });

  await pause();

  expect([ai.sent, ai.related]).toEqual([[], []]);
});

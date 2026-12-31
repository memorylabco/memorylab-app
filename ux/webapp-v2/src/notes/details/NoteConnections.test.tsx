import { deleteDocument, connections as storedConnections, saveConnection } from '@memorylab/storage';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeRelatedNotes } from '../../linkPicker/test/fakeRelatedNotes';
import { revisionApp } from '../../revision/test/revisionApp';

beforeEach(() => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const describedByAi = {
  relation: 'partOf',
  reason: 'The Krebs cycle runs inside the mitochondria as one stage of respiration.',
  madeBy: 'ai',
  model: 'gpt-5-mini',
  confidence: 0.8,
} as const;

/** The note the tests open, n1, with the notes it can connect to. */
function connectionsApp() {
  const app = revisionApp();
  app.note({ id: 'n1', title: 'Mitochondria', content: 'Where respiration happens.' });
  app.note({ id: 'n2', title: 'Krebs cycle', content: 'Acetyl-CoA joins oxaloacetate.' });
  app.note({ id: 'n3', title: 'ATP synthase', content: 'Makes ATP from a proton gradient.' });
  app.note({ id: 'n4', title: 'Glycolysis', content: 'Splits glucose into pyruvate.' });
  return {
    ...app,
    connect: (fields: Parameters<typeof saveConnection>[2]) => saveConnection(app.db, app.userId, fields),
  };
}

async function connections() {
  const panel = await screen.findByRole('complementary', { name: 'Note details' });
  return within(panel).findByRole('list', { name: 'Connections' });
}

const listed = async () =>
  within(await connections())
    .queryAllByRole('listitem')
    .map((item) => within(item).getByRole('link').textContent);

async function openPicker(user: ReturnType<typeof userEvent.setup>) {
  const panel = await screen.findByRole('complementary', { name: 'Note details' });
  await user.click(await within(panel).findByRole('button', { name: 'Connect a note' }));
  return screen.findByRole('dialog', { name: 'Connect a note' });
}

const offered = (picker: HTMLElement, group: string) =>
  within(within(picker).getByRole('group', { name: group }))
    .getAllByRole('option')
    .map((option) => option.textContent);

describe('a note’s connections', () => {
  it('are listed with each one’s type and reason, made by the AI or by a person, with the other note to open', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    app.connect({ fromNoteId: 'n2', toNoteId: 'n1', ...describedByAi });
    app.connect({ fromNoteId: 'n1', toNoteId: 'n3' });
    const { path } = app.open('/notes/n1');

    const list = await connections();
    const [atp, krebs] = await within(list).findAllByRole('listitem');
    expect(krebs).toHaveTextContent('Part of');
    expect(krebs).toHaveTextContent('Krebs cycle is part of Mitochondria');
    expect(krebs).toHaveTextContent(describedByAi.reason);
    expect(atp).toHaveTextContent('Linked');

    await user.click(within(krebs!).getByRole('link', { name: 'Krebs cycle' }));

    await waitFor(() => expect(path()).toBe('/notes/n2'));
  });

  it('leave out removed, outdated and unchecked connections, and those to an archived or deleted note', async () => {
    const app = connectionsApp();
    app.note({ id: 'archived', title: 'Old mitochondria', isArchived: true });
    app.note({ id: 'deleted', title: 'Deleted mitochondria' });
    deleteDocument(app.db, app.userId, 'deleted');
    app.connect({ fromNoteId: 'n1', toNoteId: 'n2', ...describedByAi });
    app.connect({ fromNoteId: 'n1', toNoteId: 'n3', ...describedByAi, state: 'removed' });
    app.connect({ fromNoteId: 'n1', toNoteId: 'n4', ...describedByAi, state: 'outdated' });
    app.connect({ fromNoteId: 'n4', toNoteId: 'n1', ...describedByAi, state: 'toCheck' });
    app.connect({ fromNoteId: 'n1', toNoteId: 'archived' });
    app.connect({ fromNoteId: 'deleted', toNoteId: 'n1' });
    app.open('/notes/n1');

    await waitFor(async () => expect(await listed()).toEqual(['Krebs cycle']));
  });

  it('are removed when a person removes one, whoever made it, and stay kept as removed', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    const ai = app.connect({ fromNoteId: 'n1', toNoteId: 'n2', ...describedByAi });
    app.connect({ fromNoteId: 'n1', toNoteId: 'n3' });
    app.open('/notes/n1');

    await user.click(await within(await connections()).findByRole('button', { name: 'Remove connection to Krebs cycle' }));

    await waitFor(async () => expect(await listed()).toEqual(['ATP synthase']));
    expect(app.stored(ai.id)).toMatchObject({ ...describedByAi, state: 'removed', _deleted: false });
  });

  it('come back as they were with Undo after a person removes one', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    const ai = app.connect({ fromNoteId: 'n1', toNoteId: 'n2', ...describedByAi });
    app.connect({ fromNoteId: 'n1', toNoteId: 'n3' });
    app.open('/notes/n1');
    const before = app.stored(ai.id);

    await user.click(await within(await connections()).findByRole('button', { name: 'Remove connection to Krebs cycle' }));
    await waitFor(async () => expect(await listed()).toEqual(['ATP synthase']));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    await waitFor(async () => expect(await listed()).toEqual(['ATP synthase', 'Krebs cycle']));
    expect(app.stored(ai.id)).toEqual({ ...before, updatedAt: expect.any(Number) });
  });

  it('say when Undo could not bring a removed connection back, which stays removed', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    const ai = app.connect({ fromNoteId: 'n1', toNoteId: 'n2', ...describedByAi });
    app.open('/notes/n1');
    app.refuseNext('restoreConnection');

    await user.click(await within(await connections()).findByRole('button', { name: 'Remove connection to Krebs cycle' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(await screen.findByText('Memory Lab couldn’t bring the connection back. Try again.')).toBeInTheDocument();
    expect(app.stored(ai.id)).toMatchObject({ state: 'removed' });
    const panel = await screen.findByRole('complementary', { name: 'Note details' });
    expect(within(panel).getByRole('heading', { name: 'Connections · 0' })).toBeInTheDocument();
  });

  it('say when a removal could not be saved, and stay listed', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    app.connect({ fromNoteId: 'n1', toNoteId: 'n2', ...describedByAi });
    app.open('/notes/n1');
    app.refuseNext('removeConnection');

    await user.click(await within(await connections()).findByRole('button', { name: 'Remove connection to Krebs cycle' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t save that change. Try again.');
    expect(await listed()).toEqual(['Krebs cycle']);
  });
});

describe('connecting a note', () => {
  it('offers the notes related by meaning first, and saves the one chosen as a person’s applied connection', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    const ai = fakeRelatedNotes(app.firebase, () => ['n4', 'n2']);
    app.open('/notes/n1');

    const picker = await openPicker(user);
    await waitFor(() => expect(offered(picker, 'Related by meaning')).toEqual(['Glycolysis', 'Krebs cycle']));
    expect(ai.sent).toEqual([expect.objectContaining({ noteId: 'n1' })]);
    await user.click(within(picker).getByRole('option', { name: 'Glycolysis' }));

    await waitFor(async () => expect(await listed()).toEqual(['Glycolysis']));
    expect(storedConnections(app.db, app.userId)).toEqual([
      expect.objectContaining({ fromNoteId: 'n1', toNoteId: 'n4', madeBy: 'person', state: 'applied', relation: null, reason: null }),
    ]);
  });

  it('finds any other note by its title, but those already connected', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    fakeRelatedNotes(app.firebase, () => []);
    app.connect({ fromNoteId: 'n1', toNoteId: 'n2', ...describedByAi });
    app.note({ id: 'archived', title: 'Krebs, archived', isArchived: true });
    app.note({ id: 'n5', title: 'Krebs, the man' });
    app.open('/notes/n1');

    const picker = await openPicker(user);
    await user.type(within(picker).getByRole('combobox', { name: 'Find a note' }), 'krebs');

    await waitFor(() => expect(within(picker).getAllByRole('option').map((option) => option.textContent)).toEqual(['Krebs, the man']));
  });

  it('finds notes, related by meaning or not, whose titles hold every word typed, in any order', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    fakeRelatedNotes(app.firebase, () => ['n2', 'n4']);
    app.note({ id: 'n5', title: 'The cycle Krebs found' });
    app.open('/notes/n1');

    const picker = await openPicker(user);
    await waitFor(() => expect(offered(picker, 'Related by meaning')).toEqual(['Krebs cycle', 'Glycolysis']));
    await user.type(within(picker).getByRole('combobox', { name: 'Find a note' }), 'cycle krebs');

    await waitFor(() => expect(offered(picker, 'Notes')).toEqual(['The cycle Krebs found']));
    expect(offered(picker, 'Related by meaning')).toEqual(['Krebs cycle']);
  });

  it('connects again a pair whose connection was removed', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    fakeRelatedNotes(app.firebase, () => ['n2']);
    const removed = app.connect({ fromNoteId: 'n1', toNoteId: 'n2', ...describedByAi, state: 'removed' });
    app.open('/notes/n1');

    const picker = await openPicker(user);
    await user.click(await within(picker).findByRole('option', { name: 'Krebs cycle' }));

    await waitFor(() => expect(app.stored(removed.id)).toMatchObject({ madeBy: 'person', state: 'applied', reason: null }));
    expect(await listed()).toEqual(['Krebs cycle']);
  });

  it('offers only notes matching what is typed, while the matches are still being read', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    fakeRelatedNotes(app.firebase, () => []);
    app.open('/notes/n1');

    const picker = await openPicker(user);
    await waitFor(() => expect(offered(picker, 'Notes')).toContain('Glycolysis'));
    const release = app.holdReads('connectionCandidates');
    await user.type(within(picker).getByRole('combobox', { name: 'Find a note' }), 'azzz');

    expect(within(picker).queryAllByRole('option')).toEqual([]);
    await user.keyboard('{ArrowDown}{Enter}');
    release();

    await waitFor(() => expect(within(picker).getByText('No notes match')).toBeInTheDocument());
    expect(storedConnections(app.db, app.userId)).toEqual([]);
  });

  it('says there is no other note to connect, before anything is typed, when every other note is connected', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    fakeRelatedNotes(app.firebase, () => []);
    app.note({ id: 'n1', title: 'Mitochondria' });
    app.note({ id: 'n2', title: 'Krebs cycle' });
    saveConnection(app.db, app.userId, { fromNoteId: 'n1', toNoteId: 'n2', ...describedByAi });
    app.open('/notes/n1');

    const picker = await openPicker(user);

    expect(await within(picker).findByText('No other notes to connect.')).toBeInTheDocument();
    await user.type(within(picker).getByRole('combobox', { name: 'Find a note' }), 'azzz');
    expect(await within(picker).findByText('No notes match')).toBeInTheDocument();
  });

  it('asks for related notes other than those connected, when opened before they are read', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    const ai = fakeRelatedNotes(app.firebase, () => ['n2', 'n4']);
    app.connect({ fromNoteId: 'n1', toNoteId: 'n2', ...describedByAi });
    const release = app.holdReads('listedConnections');
    app.open('/notes/n1');

    const picker = await openPicker(user);
    release();

    await waitFor(() => expect(offered(picker, 'Related by meaning')).toEqual(['Glycolysis']));
    expect(ai.sent).toEqual([expect.objectContaining({ noteId: 'n1', exclude: ['n2'] })]);
  });

  it('finds notes by title alone, asking nothing, while offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    const app = connectionsApp();
    const ai = fakeRelatedNotes(app.firebase, () => ['n2']);
    app.open('/notes/n1');

    const picker = await openPicker(user);
    await user.type(within(picker).getByRole('combobox', { name: 'Find a note' }), 'gly');
    const glycolysis = await within(picker).findByRole('option', { name: 'Glycolysis' });
    expect(within(picker).queryByRole('group', { name: 'Related by meaning' })).not.toBeInTheDocument();
    await user.click(glycolysis);

    await waitFor(async () => expect(await listed()).toEqual(['Glycolysis']));
    expect(ai.urls).toEqual([]);
  });

  it('finds notes by title when the server has no related notes', async () => {
    const user = userEvent.setup();
    const app = connectionsApp();
    const ai = fakeRelatedNotes(app.firebase, () => ['n2']);
    ai.fail = 404;
    app.open('/notes/n1');

    const picker = await openPicker(user);
    await waitFor(() => expect(ai.urls).not.toEqual([]));

    await waitFor(() =>
      expect(within(picker).getAllByRole('option').map((option) => option.textContent)).toEqual(
        expect.arrayContaining(['Krebs cycle', 'ATP synthase', 'Glycolysis']),
      ),
    );
    expect(within(picker).queryByRole('group', { name: 'Related by meaning' })).not.toBeInTheDocument();
  });
});

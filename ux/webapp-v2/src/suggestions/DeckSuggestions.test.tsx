import { updateDocument } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revisionApp } from '../revision/test/revisionApp';
import { clearDeckSuggestions } from './cache';
import { fakeCaptureSuggest } from './test/fakeCaptureSuggest';

type App = ReturnType<typeof revisionApp>;

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const table = () => screen.findByRole('table', { name: 'Notes' });

const accept = (title: string, deck: string) => screen.findByRole('button', { name: `Move ${title} to ${deck}` });

const row = async (title: string) =>
  within(await table())
    .getAllByRole('row')
    .find((each) => within(each).queryByRole('link', { name: new RegExp(title) }))!;

const pendingPush = (app: App, id: string) =>
  app.db
    .select({ pendingPush: content.pendingPush })
    .from(content)
    .where(and(eq(content.userId, app.userId), eq(content.id, id)))
    .get()?.pendingPush;

/** Cell Biology and Spanish, an archived deck, and two ungrouped notes the model files in the first two. */
function seed() {
  const app = revisionApp();
  const cells = app.deck('Cell Biology');
  const spanish = app.deck('Spanish');
  const shelved = app.deck('Shelved', { isArchived: true });
  const atp = app.note({ title: 'ATP yield', content: 'Roughly 30 ATP, see [[n9|glycolysis]].' });
  const ser = app.note({ title: 'Ser vs estar', content: 'Ser for identity.' });
  const decksFor: Record<string, string> = { 'ATP yield': cells, 'Ser vs estar': spanish };
  const ai = fakeCaptureSuggest(app.firebase, (note) => decksFor[note.title] ?? null);
  return { app, ai, cells, spanish, shelved, atp, ser };
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Deck suggestions for ungrouped notes', () => {
  it("asks the AI for a deck for each ungrouped note, from the user's decks not archived, without the note's links", async () => {
    const { app, ai, cells, spanish, atp: atpId } = seed();
    app.open('/notes?filter=ungrouped');

    expect(await accept('ATP yield', 'Cell Biology')).toHaveTextContent('Cell Biology');
    expect(await accept('Ser vs estar', 'Spanish')).toBeInTheDocument();
    expect(ai.sent).toHaveLength(2);
    const atp = ai.sent.find((sent) => sent.title === 'ATP yield')!;
    expect(atp.userId).toBe(app.userId);
    expect(atp.noteId).toBe(atpId);
    expect(atp.content).toBe('Roughly 30 ATP, see glycolysis.');
    expect(atp.decks.map((deck) => deck.id).sort()).toEqual([cells, spanish].sort());
    expect(screen.getByText(/Dashed decks are AI suggestions/)).toBeInTheDocument();
  });

  it('moves the note to the suggested deck on Accept, marked for push', async () => {
    const user = userEvent.setup();
    const { app, cells, atp } = seed();
    app.open('/notes?filter=ungrouped');

    await user.click(await accept('ATP yield', 'Cell Biology'));

    await waitFor(() => expect(app.stored(atp)?.topicId).toBe(cells));
    expect(pendingPush(app, atp)).toBe(true);
    expect(await screen.findByText('ATP yield moved to Cell Biology.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('link', { name: /ATP yield/ })).toBeNull());
  });

  it('only suggests under Autopilot too, moving no note until Accept is clicked', async () => {
    const { app, atp, ser } = seed();
    app.settings({ aiMode: 'autopilot' });
    app.open('/notes?filter=ungrouped');

    await accept('ATP yield', 'Cell Biology');
    await accept('Ser vs estar', 'Spanish');
    await settle();

    expect(app.stored(atp)?.topicId).toBeNull();
    expect(app.stored(ser)?.topicId).toBeNull();
  });

  it("opens the deck picker on Change, and moves the note to the deck chosen instead", async () => {
    const user = userEvent.setup();
    const { app, spanish, atp } = seed();
    app.open('/notes?filter=ungrouped');

    await user.click(await screen.findByRole('button', { name: 'Choose another deck for ATP yield' }));
    const picker = await screen.findByRole('dialog', { name: 'Move to deck' });
    expect(within(picker).getAllByRole('option').map((option) => option.textContent)).toEqual(['Cell Biology', 'Spanish']);
    await user.click(within(picker).getByRole('option', { name: 'Spanish' }));

    await waitFor(() => expect(app.stored(atp)?.topicId).toBe(spanish));
    expect(pendingPush(app, atp)).toBe(true);
  });

  it('asks about each note once, a few at a time, and sends nothing when the filter is opened again', async () => {
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    for (let i = 1; i <= 50; i += 1) app.note({ id: `n${i}`, title: `Note ${i}` });
    const ai = fakeCaptureSuggest(app.firebase, () => cells);
    const release = ai.hold();
    const first = app.open('/notes?filter=ungrouped');

    await waitFor(() => expect(ai.sent.length).toBeGreaterThan(0));
    await settle();
    const before = ai.sent.length;
    release();
    await waitFor(() => expect(ai.sent).toHaveLength(50));
    expect(before).toBeLessThan(50);
    expect(ai.mostAtOnce).toBeLessThanOrEqual(5);
    expect(new Set(ai.sent.map((sent) => sent.title)).size).toBe(50);
    // The rows drawn are those near the window.
    const drawn = () => screen.findAllByRole('button', { name: /^Move Note \d+ to Cell Biology$/ });
    await waitFor(async () => expect((await drawn()).length).toBe(document.querySelectorAll('[data-row]').length));
    first.unmount();

    app.open('/notes?filter=ungrouped');
    expect((await drawn()).length).toBeGreaterThan(0);
    await settle();
    expect(ai.sent).toHaveLength(50);
  });

  it('sends no more requests once another filter is picked', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    for (let i = 1; i <= 20; i += 1) app.note({ title: `Note ${i}` });
    const ai = fakeCaptureSuggest(app.firebase, () => cells);
    const release = ai.hold();
    app.open('/notes?filter=ungrouped');
    await waitFor(() => expect(ai.sent.length).toBeGreaterThan(0));
    await settle();
    const before = ai.sent.length;

    await user.click(await screen.findByRole('tab', { name: /^All/ }));
    release();
    await settle();

    expect(ai.sent).toHaveLength(before);
  });

  it('sends nothing about a waiting note once it has been moved to a deck', async () => {
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    const ids = Array.from({ length: 20 }, (_, i) => app.note({ title: `Note ${i + 1}` }));
    const ai = fakeCaptureSuggest(app.firebase, () => cells);
    const release = ai.hold();
    app.open('/notes?filter=ungrouped');
    await waitFor(() => expect(ai.sent.length).toBeGreaterThan(0));
    await settle();
    const before = ai.sent.length;

    await app.storage.write('moveNotes', app.userId, ids, cells);
    expect(await screen.findByText('Every note is in a deck.')).toBeInTheDocument();
    release();
    await settle();

    expect(ai.sent).toHaveLength(before);
  });

  it('sends no more requests once the last deck is archived, and asks about the rest once there is a deck again', async () => {
    const app = revisionApp();
    const cells = app.deck('Cell Biology');
    for (let i = 1; i <= 20; i += 1) app.note({ title: `Note ${i}` });
    const ai = fakeCaptureSuggest(app.firebase, () => cells);
    const release = ai.hold();
    app.open('/notes?filter=ungrouped');
    await waitFor(() => expect(ai.sent.length).toBeGreaterThan(0));
    await settle();
    const before = ai.sent.length;

    await app.storage.write('updateDocument', app.userId, cells, { isArchived: true });
    await waitFor(() => expect(screen.queryByText(/Dashed decks are AI suggestions/)).toBeNull());
    release();
    await settle();
    expect(ai.sent).toHaveLength(before);

    await app.storage.write('updateDocument', app.userId, cells, { isArchived: false });
    await waitFor(() => expect(ai.sent).toHaveLength(20));
  });

  it("sends none of one account's notes once another account signs in", async () => {
    const { app, ai } = seed();
    const release = ai.hold();
    app.open('/notes?filter=ungrouped');
    await waitFor(() => expect(ai.sent.length).toBeGreaterThan(0));

    await act(() => app.firebase.signInWithCustomToken(app.firebase.issueCustomToken('bo@example.com')));
    release();
    await settle();

    expect(ai.sent.filter((sent) => sent.userId !== app.userId)).toEqual([]);
  });

  it('keeps the suggestion for an edited note when the reply about its earlier text comes last', async () => {
    const { app, ai, atp } = seed();
    const release = ai.hold((capture) => capture.content.startsWith('Roughly'));
    app.open('/notes?filter=ungrouped');
    await accept('Ser vs estar', 'Spanish');

    await app.storage.write('updateDocument', app.userId, atp, { content: 'About 32 ATP per glucose.' });
    expect(await accept('ATP yield', 'Cell Biology')).toBeInTheDocument();
    release();
    await settle();

    expect(screen.getByRole('button', { name: 'Move ATP yield to Cell Biology' })).toBeInTheDocument();
  });

  it('suggests a deck again for a note whose text is changed and then changed back', async () => {
    const { app, ai, atp } = seed();
    app.open('/notes?filter=ungrouped');
    await accept('ATP yield', 'Cell Biology');
    const original = app.stored(atp)!.content;

    await app.storage.write('updateDocument', app.userId, atp, { content: 'About 32 ATP per glucose.' });
    await waitFor(() => expect(ai.sent).toHaveLength(3));
    await accept('ATP yield', 'Cell Biology');
    await app.storage.write('updateDocument', app.userId, atp, { content: original });

    await waitFor(() => expect(ai.sent).toHaveLength(4));
    expect(await accept('ATP yield', 'Cell Biology')).toBeInTheDocument();
  });

  it('asks again about a note only once its text has changed, showing no suggestion for it until then', async () => {
    const { app, ai, atp } = seed();
    const first = app.open('/notes?filter=ungrouped');
    await accept('ATP yield', 'Cell Biology');
    first.unmount();

    await app.storage.write('updateDocument', app.userId, atp, { content: 'About 32 ATP per glucose.' });
    const release = ai.hold();
    app.open('/notes?filter=ungrouped');

    await waitFor(() => expect(ai.sent).toHaveLength(3));
    expect(ai.sent[2]).toMatchObject({ title: 'ATP yield', content: 'About 32 ATP per glucose.' });
    expect(await accept('Ser vs estar', 'Spanish')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move ATP yield to Cell Biology' })).toBeNull();
    release();
    expect(await accept('ATP yield', 'Cell Biology')).toBeInTheDocument();
  });

  it('drops the suggestion of a note that gains a deck in another tab, and one for a deck archived or deleted since', async () => {
    const { app, cells, spanish, ser } = seed();
    const krebs = app.note({ title: 'Krebs cycle' });
    fakeCaptureSuggest(app.firebase, (note) => ({ 'ATP yield': cells, 'Ser vs estar': spanish, 'Krebs cycle': spanish })[note.title] ?? null);
    app.open('/notes?filter=ungrouped');
    await accept('ATP yield', 'Cell Biology');
    await accept('Krebs cycle', 'Spanish');

    await app.storage.write('moveNotes', app.userId, [ser], cells);
    await waitFor(() => expect(screen.queryByRole('link', { name: /Ser vs estar/ })).toBeNull());

    await app.storage.write('updateDocument', app.userId, cells, { isArchived: true });
    await app.storage.write('deleteDocument', app.userId, spanish);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Move .* to / })).toBeNull());
    expect(within(await row('ATP yield')).getByText('Ungrouped')).toBeInTheDocument();
    expect(within(await row('Krebs cycle')).getByText('Ungrouped')).toBeInTheDocument();
    expect(app.stored(krebs)?.topicId).toBeNull();
  });

  it("doesn't move a note that gained a deck after Accept was clicked", async () => {
    const user = userEvent.setup();
    const { app, spanish, atp } = seed();
    app.open('/notes?filter=ungrouped');
    const button = await accept('ATP yield', 'Cell Biology');

    const release = app.hold();
    await user.click(button);
    updateDocument(app.db, app.userId, atp, { topicId: spanish });
    release();

    expect(await screen.findByText(/didn’t move ATP yield/)).toBeInTheDocument();
    expect(app.stored(atp)?.topicId).toBe(spanish);
  });

  it('sends nothing while offline and says AI suggestions are paused, then asks once back online', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { app, ai } = seed();
    app.open('/notes?filter=ungrouped');

    expect(await screen.findByText(/You’re offline, so AI suggestions are paused/)).toBeInTheDocument();
    await settle();
    expect(ai.sent).toHaveLength(0);
    expect(within(await row('ATP yield')).getByText('Ungrouped')).toBeInTheDocument();

    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    expect(await accept('ATP yield', 'Cell Biology')).toBeInTheDocument();
    expect(ai.sent).toHaveLength(2);
  });

  it('shows nothing wrong when the AI fails, and the notes can still be moved by hand', async () => {
    const user = userEvent.setup();
    const { app, ai, spanish, atp } = seed();
    ai.fail = 502;
    app.open('/notes?filter=ungrouped');

    await waitFor(() => expect(ai.sent).toHaveLength(2));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move ATP yield to/ })).toBeNull();
    expect(within(await row('ATP yield')).getByText('Ungrouped')).toBeInTheDocument();

    await user.click(await screen.findByRole('checkbox', { name: 'Select ATP yield' }));
    await user.click(within(await screen.findByRole('toolbar', { name: 'Selected notes' })).getByRole('button', { name: 'Move to deck' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Move to deck' })).getByRole('option', { name: 'Spanish' }));
    await waitFor(() => expect(app.stored(atp)?.topicId).toBe(spanish));
  });

  it('asks again after a failure only when the filter is opened again', async () => {
    const { app, ai } = seed();
    ai.fail = 500;
    const first = app.open('/notes?filter=ungrouped');
    await waitFor(() => expect(ai.sent).toHaveLength(2));
    await settle();
    expect(ai.sent).toHaveLength(2);
    first.unmount();

    ai.fail = undefined;
    app.open('/notes?filter=ungrouped');
    expect(await accept('ATP yield', 'Cell Biology')).toBeInTheDocument();
    expect(ai.sent).toHaveLength(4);
  });

  it('asks nothing outside the Ungrouped filter, or when there is no deck to suggest', async () => {
    const app = revisionApp();
    app.note({ title: 'ATP yield' });
    const ai = fakeCaptureSuggest(app.firebase, () => null);
    app.open('/notes?filter=ungrouped');
    await table();
    await settle();
    expect(ai.sent).toHaveLength(0);

    const other = seed();
    other.app.open('/notes');
    await table();
    await settle();
    expect(other.ai.sent).toHaveLength(0);
  });

  it("asks again after clearDeckSuggestions forgets the user's suggestions", async () => {
    const { app, ai } = seed();
    const first = app.open('/notes?filter=ungrouped');
    await accept('ATP yield', 'Cell Biology');
    first.unmount();

    clearDeckSuggestions(app.userId);
    app.open('/notes?filter=ungrouped');

    expect(await accept('ATP yield', 'Cell Biology')).toBeInTheDocument();
    expect(ai.sent).toHaveLength(4);
  });

  it('opens on the Ungrouped filter from Home’s Sort them', async () => {
    const user = userEvent.setup();
    const { app } = seed();
    const { path } = app.open('/');

    await user.click(await screen.findByRole('link', { name: /Sort them/ }));

    expect(path()).toBe('/notes?filter=ungrouped');
    expect(await accept('ATP yield', 'Cell Biology')).toBeInTheDocument();
  });
});

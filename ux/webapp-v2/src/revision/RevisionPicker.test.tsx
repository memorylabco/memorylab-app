import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { revisionApp } from './test/revisionApp';

const day = 86_400_000;
const dueIn = (days: number) => ({ nextReviewDate: new Date(Date.now() + days * day).toISOString() });

const picker = () => screen.findByRole('dialog', { name: 'Start revision' });
const deckBox = (name: string | RegExp) => screen.getByRole('checkbox', { name });
const progress = () => screen.findByText(/^\d+ of \d+$/);
const summary = () => within(screen.getByRole('dialog', { name: 'Start revision' })).getByRole('status');

function library() {
  const app = revisionApp();
  const biology = app.topic('Biology');
  const cells = app.deck('Cell Biology', { topicId: biology });
  const verbs = app.deck('Spanish verbs');
  const genetics = app.deck('Genetics', { topicId: biology });
  app.note({ title: 'Mitochondria', topicId: cells });
  app.note({ title: 'Ribosomes', topicId: cells });
  app.note({ title: 'Ser and estar', topicId: verbs });
  app.note({ title: 'Mendel', topicId: genetics, reviewData: dueIn(3) });
  return { app, cells, verbs, genetics };
}

describe('the deck picker', () => {
  it('ticks every deck with notes due, offers no deck with none, and starts a session of the ticked decks', async () => {
    const user = userEvent.setup();
    const { app } = library();
    const { path } = app.open('/revision');

    await picker();
    expect(screen.getByRole('navigation', { name: 'Main', hidden: true })).toBeInTheDocument();
    expect(summary()).toHaveTextContent(/^3 notes\s*About 2 min$/);
    expect(deckBox(/Cell Biology/)).toBeChecked();
    expect(deckBox(/Spanish verbs/)).toBeChecked();
    expect(deckBox(/Genetics/)).toBeDisabled();
    expect(within(deckBox(/Genetics/).closest('label')!).getByText('Nothing due')).toBeInTheDocument();
    expect(within(deckBox(/Cell Biology/).closest('label')!).getByText('Biology')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Start/ }));

    expect(path()).toMatch(/^\/revision\/session/);
    expect(await progress()).toHaveTextContent('1 of 3');
  });

  it("opens with only a deck's own notes ticked from that deck's Revise", async () => {
    const user = userEvent.setup();
    const { app, verbs } = library();
    app.open(`/revision?deck=${verbs}`);

    await picker();
    expect(deckBox(/Spanish verbs/)).toBeChecked();
    expect(deckBox(/Cell Biology/)).not.toBeChecked();
    expect(summary()).toHaveTextContent('1 note');

    await user.click(screen.getByRole('button', { name: /^Start/ }));

    expect(await progress()).toHaveTextContent('1 of 1');
    expect(screen.getByText('Ser and estar')).toBeInTheDocument();
  });

  it('ticks nothing from the Revise of a deck with nothing due', async () => {
    const { app, genetics } = library();
    app.open(`/revision?deck=${genetics}`);
    await picker();

    expect(deckBox(/Cell Biology/)).not.toBeChecked();
    expect(deckBox(/Spanish verbs/)).not.toBeChecked();
    expect(summary()).toHaveTextContent('Pick at least one deck');
    expect(screen.getByRole('button', { name: /^Start/ })).toBeDisabled();
  });

  it('leaves an unticked deck out, and Everything due ticks every deck again', async () => {
    const user = userEvent.setup();
    const { app } = library();
    app.open('/revision');
    await picker();

    await user.click(deckBox(/Cell Biology/));
    expect(summary()).toHaveTextContent('1 note');
    expect(deckBox('Everything due')).not.toBeChecked();

    await user.click(deckBox('Everything due'));
    expect(deckBox(/Cell Biology/)).toBeChecked();
    expect(summary()).toHaveTextContent('3 notes');

    await user.click(deckBox('Everything due'));
    expect(summary()).toHaveTextContent('Pick at least one deck');
    expect(screen.getByRole('button', { name: /^Start/ })).toBeDisabled();
  });

  it('offers due notes without a deck as Ungrouped', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ title: 'Loose note' });
    app.note({ title: 'In a deck that was deleted', topicId: 'gone' });
    app.open('/revision');
    await picker();

    expect(deckBox(/Ungrouped/)).toBeChecked();
    await user.click(screen.getByRole('button', { name: /^Start/ }));

    expect(await progress()).toHaveTextContent('1 of 2');
  });

  it('holds a session to 10 notes until the notes-per-session setting says otherwise', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    for (let n = 0; n < 12; n++) app.note({ title: `Note ${n}` });
    const first = app.open('/revision');

    await picker();
    await user.click(screen.getByRole('button', { name: /^Start/ }));
    expect(await progress()).toHaveTextContent('1 of 10');
    first.unmount();

    app.settings({ revisionNotesCount: 5 });
    app.open('/revision');
    await picker();
    await user.click(screen.getByRole('button', { name: /^Start/ }));
    expect(await progress()).toHaveTextContent('1 of 5');
  });

  it('says how many of the notes due in the ticked decks the session takes, and that the rest wait', async () => {
    const user = userEvent.setup();
    const { app } = library();
    app.settings({ revisionNotesCount: 2 });
    app.open('/revision');

    await picker();
    expect(summary()).toHaveTextContent('2 of 3 notes');
    expect(summary()).toHaveTextContent('The rest wait for your next session.');

    await user.click(deckBox(/Spanish verbs/));
    expect(summary()).toHaveTextContent(/^2 notes\s*About 1 min$/);
  });

  it('starts on Enter', async () => {
    const user = userEvent.setup();
    const { app } = library();
    const { path } = app.open('/revision');
    await picker();

    await user.click(deckBox(/Spanish verbs/));
    await user.keyboard('{Enter}');

    expect(await progress()).toHaveTextContent('1 of 2');
    expect(path()).toMatch(/^\/revision\/session/);
  });

  it('starts on Enter pressed as soon as it opens', async () => {
    const user = userEvent.setup();
    const { app } = library();
    const { router, path } = app.open('/notes');
    await router.navigate('/revision');
    const dialog = await picker();
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Enter}');

    expect(await progress()).toHaveTextContent('1 of 3');
    expect(path()).toMatch(/^\/revision\/session/);
  });

  it('goes back where it was opened from on Cancel', async () => {
    const user = userEvent.setup();
    const { app } = library();
    const { router, path } = app.open('/notes');
    await router.navigate('/revision');
    await picker();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(path()).toBe('/notes');
  });

  it('says so when the notes can’t be read', async () => {
    const { app } = library();
    app.refuse('This browser keeps no lasting storage');
    app.open('/revision');

    expect(within(await picker()).getByRole('alert')).toHaveTextContent('Your notes couldn’t be read');
    expect(screen.queryByRole('button', { name: /^Start/ })).not.toBeInTheDocument();
  });

  it('sends a session with no decks or notes to the picker, which closes to Home', async () => {
    const user = userEvent.setup();
    const { app } = library();
    const { path } = app.open('/revision/session');

    await picker();
    expect(path()).toBe('/revision');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(path()).toBe('/');
  });
});

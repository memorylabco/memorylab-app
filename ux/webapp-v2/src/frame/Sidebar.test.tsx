import { deckSwatches, type PageNode } from '@memorylab/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { DeckGroup } from './frameData';
import type { Place } from './place';
import { Sidebar } from './Sidebar';

const [orange, , , blue] = deckSwatches;

const deckGroups: DeckGroup[] = [
  {
    topicId: 'biology',
    path: ['Biology'],
    decks: [
      { id: 'cell-biology', title: 'Cell Biology', color: orange.hex, due: 8 },
      { id: 'genetics', title: 'Genetics', due: 0 },
    ],
  },
  { topicId: 'spanish', path: ['Languages', 'Spanish'], decks: [{ id: 'verbs', title: 'Spanish verbs', color: blue.hex, due: 6 }] },
];

const pages: PageNode[] = [
  {
    id: 'thesis',
    title: 'Thesis reading',
    children: [
      {
        id: 'week-3',
        title: 'Week 3 — Energy',
        children: [
          { id: 'atp', title: 'ATP synthase', children: [] },
          { id: 'etc', title: 'Electron transport', children: [] },
        ],
      },
    ],
  },
  { id: 'interviews', title: 'Interview prep', children: [] },
];

function showSidebar(place: Place = { screen: 'home' }, overrides: Partial<{ due: number; notes: number }> = {}) {
  const view = render(sidebarAt(place, overrides));
  return { ...view, moveTo: (next: Place) => view.rerender(sidebarAt(next, overrides)) };
}

function sidebarAt(place: Place, overrides: Partial<{ due: number; notes: number }>) {
  const noop = () => {};
  return (
    <MemoryRouter>
      <Sidebar
        place={place}
        due={overrides.due ?? 18}
        notes={overrides.notes ?? 572}
        deckGroups={deckGroups}
        pages={pages}
        onHide={noop}
        onSearch={noop}
        onNewDeck={noop}
        onNewPage={noop}
      />
    </MemoryRouter>
  );
}

describe('the sidebar', () => {
  it('is the main navigation, and names every button that shows only an icon', () => {
    showSidebar();

    const nav = screen.getByRole('navigation', { name: 'Main' });
    for (const name of ['Hide sidebar', 'Search', 'New deck', 'New page']) {
      expect(within(nav).getByRole('button', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
    }
    for (const name of ['Memory Lab', 'New note', 'Home', 'Revise', 'All notes', 'Connections', 'Archive']) {
      expect(within(nav).getByRole('link', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
    }
  });

  it('shows how many notes are due on Revise and how many notes there are on All notes', () => {
    showSidebar({ screen: 'home' }, { due: 18, notes: 572 });

    expect(screen.getByRole('link', { name: 'Revise 18 due' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All notes 572' })).toBeInTheDocument();
  });

  it('marks the screen you are on as the current page', () => {
    const { unmount } = showSidebar({ screen: 'notes' });

    expect(screen.getByRole('link', { name: /^All notes/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
    unmount();

    showSidebar({ screen: 'deck', deckId: 'verbs' });
    expect(screen.getByRole('link', { name: /^Spanish verbs/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: /^Cell Biology/ })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: /^All notes/ })).not.toHaveAttribute('aria-current');
  });

  it('names each topic by its path, and folds its decks away', async () => {
    const user = userEvent.setup();
    showSidebar();

    const spanish = screen.getByRole('button', { name: /^Languages › Spanish/ });
    expect(spanish).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: /^Spanish verbs/ })).toHaveAttribute('href', '/decks/verbs');

    await user.click(spanish);

    expect(spanish).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: /^Spanish verbs/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Cell Biology/ })).toBeInTheDocument();
  });

  it("colours each deck's swatch with the deck's colour", () => {
    showSidebar();

    const swatch = (deck: string) =>
      within(screen.getByRole('link', { name: new RegExp(`^${deck}`) })).getByTestId('deck-swatch');
    expect(swatch('Cell Biology')).toHaveStyle({ backgroundColor: orange.hex });
    expect(swatch('Spanish verbs')).toHaveStyle({ backgroundColor: blue.hex });
    for (const { hex } of deckSwatches) expect(swatch('Genetics')).not.toHaveStyle({ backgroundColor: hex });
  });

  it('nests pages to any depth, expanding and collapsing each level', async () => {
    const user = userEvent.setup();
    showSidebar();

    const thesis = screen.getByRole('button', { name: 'Expand Thesis reading' });
    expect(thesis).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Week 3 — Energy' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Interview prep/ })).not.toBeInTheDocument();

    await user.click(thesis);
    expect(thesis).toHaveAttribute('aria-expanded', 'true');
    expect(thesis).toHaveAccessibleName('Collapse Thesis reading');
    await user.click(screen.getByRole('button', { name: 'Expand Week 3 — Energy' }));
    expect(screen.getByRole('link', { name: 'ATP synthase' })).toHaveAttribute('href', '/pages/atp');

    await user.click(thesis);
    expect(screen.queryByRole('link', { name: 'Week 3 — Energy' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ATP synthase' })).not.toBeInTheDocument();
  });

  it('opens the parents of the page you are on, and marks it current', () => {
    showSidebar({ screen: 'page', pageId: 'atp' });

    expect(screen.getByRole('button', { name: 'Collapse Thesis reading' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Collapse Week 3 — Energy' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'ATP synthase' })).toHaveAttribute('aria-current', 'page');
  });

  it('opens the parents again when you move to a page beside the one you were on', async () => {
    const user = userEvent.setup();
    const { moveTo } = showSidebar({ screen: 'page', pageId: 'atp' });
    await user.click(screen.getByRole('button', { name: 'Collapse Thesis reading' }));

    moveTo({ screen: 'page', pageId: 'etc' });

    expect(screen.getByRole('link', { name: 'Electron transport' })).toHaveAttribute('aria-current', 'page');
  });
});

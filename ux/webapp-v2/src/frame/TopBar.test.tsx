import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { SyncState } from './frameData';
import { TopBar, type Crumb } from './TopBar';

function showTopBar({
  sync = 'synced',
  sidebarHidden = false,
  crumbs = [{ label: 'Home' }],
}: { sync?: SyncState; sidebarHidden?: boolean; crumbs?: Crumb[] } = {}) {
  const noop = () => {};
  return render(
    <MemoryRouter>
      <TopBar
        crumbs={crumbs}
        sync={sync}
        sidebarHidden={sidebarHidden}
        studyAIOpen={false}
        onShowSidebar={noop}
        onSearch={noop}
        onStudyAI={noop}
      />
    </MemoryRouter>,
  );
}

const opacity = (element: HTMLElement) => Number(getComputedStyle(element).opacity || '1');

describe('the top bar', () => {
  it('says Synced while online, with Study AI ready', () => {
    showTopBar({ sync: 'synced' });

    expect(screen.getByText('Synced')).toBeInTheDocument();
    expect(screen.getByRole('banner')).not.toHaveTextContent('saved on this device');
    const studyAI = screen.getByRole('button', { name: 'Open Study AI' });
    expect(opacity(studyAI)).toBe(1);
  });

  it('says edits are saved on this device while offline, with Study AI dimmed and labelled offline', () => {
    showTopBar({ sync: 'offline' });

    expect(screen.getByRole('banner')).toHaveTextContent('Offline · saved on this device');
    expect(screen.queryByText('Synced')).not.toBeInTheDocument();
    const studyAI = screen.getByRole('button', { name: 'Study AI is offline' });
    expect(opacity(studyAI)).toBeLessThan(1);
  });

  it('says it can’t sync, with edits saved on this device, and Study AI ready', () => {
    showTopBar({ sync: 'failing' });

    expect(screen.getByRole('banner')).toHaveTextContent('Can’t sync · saved on this device');
    expect(screen.queryByText('Synced')).not.toBeInTheDocument();
    expect(opacity(screen.getByRole('button', { name: 'Open Study AI' }))).toBe(1);
  });

  it('shows where you are as breadcrumbs, the last one current', () => {
    showTopBar({ crumbs: [{ label: 'Pages' }, { label: 'Thesis reading', to: '/pages/thesis' }, { label: 'Week 3' }] });

    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Pages',
      'Thesis reading',
      'Week 3',
    ]);
    expect(within(trail).getByRole('link', { name: 'Thesis reading' })).toHaveAttribute('href', '/pages/thesis');
    expect(within(trail).getByText('Week 3')).toHaveAttribute('aria-current', 'page');
    expect(within(trail).queryByRole('link', { name: 'Pages' })).not.toBeInTheDocument();
  });

  it('offers Show sidebar, Search and New note only while the sidebar is hidden', () => {
    const { unmount } = showTopBar({ sidebarHidden: false });
    expect(screen.queryByRole('button', { name: 'Show sidebar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New note' })).not.toBeInTheDocument();
    unmount();

    showTopBar({ sidebarHidden: true });
    expect(screen.getByRole('button', { name: 'Show sidebar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New note' })).toHaveAttribute('href', '/notes/new');
  });

  it('links the profile button to Settings', () => {
    showTopBar();

    expect(screen.getByRole('link', { name: 'Profile and settings' })).toHaveAttribute('href', '/settings');
  });
});

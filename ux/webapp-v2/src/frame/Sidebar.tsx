import { deckSwatches } from '@memorylab/core';
import { useEffect, useId, useState, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/Button';
import { NewNoteLink } from '../notes/NewNoteLink';
import {
  ArchiveIcon,
  ChevronRightIcon,
  ConnectionsIcon,
  HideSidebarIcon,
  HomeIcon,
  LogoIcon,
  NotesIcon,
  PageIcon,
  PlusIcon,
  ReviseIcon,
  SearchIcon,
} from '../components/icons';
import { pageTrail, type DeckGroup, type FrameData, type PageNode, type SidebarDeck } from './frameData';
import type { Place } from './place';
import { shortcutKeyLabel } from './shortcuts';
import './Sidebar.css';

export type SidebarProps = Omit<FrameData, 'sync'> & {
  place: Place;
  onHide: () => void;
  onSearch: () => void;
  onNewDeck: () => void;
  onNewPage: () => void;
  hideRef?: Ref<HTMLButtonElement>;
};

const current = (on: boolean) => (on ? ('page' as const) : undefined);

function Due({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <>
      {' '}
      <span className="sidebar-due">
        {count} <span className="ml-visually-hidden">due</span>
      </span>
    </>
  );
}

export function Sidebar({
  place,
  due,
  notes,
  deckGroups,
  pages,
  onHide,
  onSearch,
  onNewDeck,
  onNewPage,
  hideRef,
}: SidebarProps) {
  const key = shortcutKeyLabel();
  const decksHeading = useId();
  const pagesHeading = useId();

  const items: { screen: Place['screen']; to: string; label: string; icon: ReactNode; count?: ReactNode }[] = [
    { screen: 'home', to: '/', label: 'Home', icon: <HomeIcon /> },
    { screen: 'revision', to: '/revision', label: 'Revise', icon: <ReviseIcon />, count: <Due count={due} /> },
    {
      screen: 'notes',
      to: '/notes',
      label: 'All notes',
      icon: <NotesIcon />,
      count: (
        <>
          {' '}
          <span className="sidebar-count">{notes}</span>
        </>
      ),
    },
    { screen: 'connections', to: '/connections', label: 'Connections', icon: <ConnectionsIcon /> },
    { screen: 'archive', to: '/archive', label: 'Archive', icon: <ArchiveIcon /> },
  ];

  return (
    <nav aria-label="Main" className="sidebar">
      <div className="sidebar-brand">
        <Link to="/" className="sidebar-logo">
          <span className="sidebar-logo-mark">
            <LogoIcon />
          </span>
          <span>Memory Lab</span>
        </Link>
        <Button
          ref={hideRef}
          variant="ghost"
          size="sm"
          iconOnly
          aria-label="Hide sidebar"
          title={`Hide sidebar (${key}\\)`}
          onClick={onHide}
        >
          <HideSidebarIcon />
        </Button>
      </div>

      <div className="sidebar-actions">
        <NewNoteLink className="sidebar-new-note">
          <PlusIcon size={18} strokeWidth="2.4" />
          <span className="sidebar-grow">New note</span> <kbd>N</kbd>
        </NewNoteLink>
        <button type="button" className="sidebar-search" onClick={onSearch}>
          <SearchIcon />
          <span className="sidebar-grow">Search</span> <kbd>{key === '⌘' ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
      </div>

      <ul className="sidebar-list sidebar-nav">
        {items.map((item) => (
          <li key={item.screen}>
            <Link to={item.to} className="sidebar-row sidebar-nav-item" aria-current={current(place.screen === item.screen)}>
              {item.icon}
              <span className="sidebar-grow">{item.label}</span>
              {item.count}
            </Link>
          </li>
        ))}
      </ul>

      <section aria-labelledby={decksHeading} className="sidebar-section">
        <div className="sidebar-section-head">
          <h2 id={decksHeading}>Decks</h2>
          <Button variant="ghost" size="sm" iconOnly aria-label="New deck" onClick={onNewDeck}>
            <PlusIcon />
          </Button>
        </div>
        <ul className="sidebar-list">
          {deckGroups.map((group) => (
            <Topic key={group.topicId ?? ''} group={group} place={place} />
          ))}
        </ul>
      </section>

      <section aria-labelledby={pagesHeading} className="sidebar-section">
        <div className="sidebar-section-head">
          <h2 id={pagesHeading}>Pages</h2>
          <Button variant="ghost" size="sm" iconOnly aria-label="New page" onClick={onNewPage}>
            <PlusIcon />
          </Button>
        </div>
        <PageTree pages={pages} place={place} />
      </section>
    </nav>
  );
}

function Topic({ group, place }: { group: DeckGroup; place: Place }) {
  const [open, setOpen] = useState(true);
  const title = group.topicId === null ? 'Ungrouped' : group.path.join(' › ');

  return (
    <li>
      <button type="button" className="sidebar-topic" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRightIcon className="sidebar-chevron" />
        <span className="sidebar-grow">{title}</span>
        {!open && <span className="sidebar-count">{group.decks.length + (group.notInDeck ? 1 : 0)}</span>}
      </button>
      {open && (
        <ul className="sidebar-list">
          {group.decks.map((deck) => (
            <li key={deck.id}>
              <Deck deck={deck} on={place.screen === 'deck' && place.deckId === deck.id} />
            </li>
          ))}
          {group.notInDeck && (
            <li>
              <Link to="/notes?filter=ungrouped" className="sidebar-row sidebar-deck">
                <span className="sidebar-swatch" data-none="" aria-hidden="true" />
                <span className="sidebar-grow sidebar-ellipsis">Not in a deck</span>
                <Due count={group.notInDeck.due} />
              </Link>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

function swatchOf(color: string | undefined) {
  return deckSwatches.find((swatch) => swatch.hex.toLowerCase() === color?.toLowerCase())?.hex;
}

function Deck({ deck, on }: { deck: SidebarDeck; on: boolean }) {
  return (
    <Link to={`/decks/${deck.id}`} className="sidebar-row sidebar-deck" aria-current={current(on)}>
      <span
        className="sidebar-swatch"
        data-testid="deck-swatch"
        aria-hidden="true"
        style={{ backgroundColor: swatchOf(deck.color) }}
      />
      <span className="sidebar-grow sidebar-ellipsis">{deck.title}</span>
      <Due count={deck.due} />
    </Link>
  );
}

// A page without sub-pages has no toggle, so its title moves over to line up with its siblings'.
const indent = (depth: number, parent: boolean) =>
  `calc(${depth} * var(--space-16)${parent ? '' : ' + var(--space-24)'})`;

function PageTree({ pages, place }: { pages: PageNode[]; place: Place }) {
  const currentPage = place.screen === 'page' ? place.pageId : undefined;
  const parentsOf = (id: string | undefined) => (id ? pageTrail(pages, id).slice(0, -1).map((page) => page.id) : []);
  const [expanded, setExpanded] = useState(() => new Set(parentsOf(currentPage)));

  const parents = parentsOf(currentPage);
  const parentsKey = JSON.stringify(parents);
  useEffect(() => {
    if (parents.length === 0) return;
    setExpanded((before) => new Set([...before, ...parents]));
    // parentsKey stands in for parents, which is a new array on every render.
  }, [currentPage, parentsKey]);

  const toggle = (id: string) =>
    setExpanded((before) => {
      const after = new Set(before);
      if (!after.delete(id)) after.add(id);
      return after;
    });

  const branch = (nodes: PageNode[], depth: number): ReactNode => (
    <ul className="sidebar-list">
      {nodes.map((page) => {
        const parent = page.children.length > 0;
        const open = parent && expanded.has(page.id);
        return (
          <li key={page.id}>
            <div className="sidebar-page" style={{ paddingLeft: indent(depth, parent) }}>
              {parent && (
                <button
                  type="button"
                  className="sidebar-page-toggle"
                  aria-label={`${open ? 'Collapse' : 'Expand'} ${page.title}`}
                  aria-expanded={open}
                  onClick={() => toggle(page.id)}
                >
                  <ChevronRightIcon size={14} strokeWidth="2.4" className="sidebar-chevron" />
                </button>
              )}
              <Link to={`/pages/${page.id}`} className="sidebar-row sidebar-page-link" aria-current={current(page.id === currentPage)}>
                <PageIcon className="sidebar-page-icon" />
                <span className="sidebar-ellipsis">{page.title}</span>
              </Link>
            </div>
            {open && branch(page.children, depth + 1)}
          </li>
        );
      })}
    </ul>
  );

  return branch(pages, 0);
}

import { Fragment, type Ref } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/Button';
import {
  ChevronRightIcon,
  OfflineIcon,
  PlusIcon,
  ProfileIcon,
  SearchIcon,
  ShowSidebarIcon,
  StudyAIIcon,
  SyncedIcon,
} from '../components/icons';
import type { SyncState } from './frameData';
import { shortcutKeyLabel } from './shortcuts';
import { NewNoteLink } from '../notes/NewNoteLink';
import { openedOverApp } from '../settings/link';
import './TopBar.css';

export type Crumb = { label: string; to?: string };

export type TopBarProps = {
  crumbs: Crumb[];
  sync: SyncState;
  sidebarHidden: boolean;
  studyAIOpen: boolean;
  onShowSidebar: () => void;
  onSearch: () => void;
  onStudyAI: () => void;
  showSidebarRef?: Ref<HTMLButtonElement>;
  studyAIRef?: Ref<HTMLButtonElement>;
};

export function TopBar({
  crumbs,
  sync,
  sidebarHidden,
  studyAIOpen,
  onShowSidebar,
  onSearch,
  onStudyAI,
  showSidebarRef,
  studyAIRef,
}: TopBarProps) {
  const key = shortcutKeyLabel();
  const offline = sync === 'offline';

  return (
    <header className="top-bar">
      {sidebarHidden && (
        <div className="top-bar-tools">
          <Button
            ref={showSidebarRef}
            iconOnly
            aria-label="Show sidebar"
            title={`Show sidebar (${key}\\)`}
            onClick={onShowSidebar}
          >
            <ShowSidebarIcon />
          </Button>
          <Button variant="ghost" iconOnly aria-label="Search" title={`Search (${key}K)`} onClick={onSearch}>
            <SearchIcon size={18} />
          </Button>
          <NewNoteLink
            className="ml-button"
            data-variant="ghost"
            data-size="md"
            data-icon-only=""
            aria-label="New note"
            title="New note (N)"
          >
            <PlusIcon size={18} strokeWidth="2.4" />
          </NewNoteLink>
          <span className="top-bar-divider" aria-hidden="true" />
        </div>
      )}

      <nav aria-label="Breadcrumb" className="top-bar-crumbs">
        <ol>
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <Fragment key={`${index}-${crumb.label}`}>
                <li className={index > 0 && !last ? 'top-bar-between' : undefined}>
                  {index > 0 && <ChevronRightIcon size={14} strokeWidth="2.2" className="top-bar-separator" />}
                  {last ? (
                    <span aria-current="page" className="top-bar-current">
                      {crumb.label}
                    </span>
                  ) : crumb.to ? (
                    <Link to={crumb.to}>{crumb.label}</Link>
                  ) : (
                    <span>{crumb.label}</span>
                  )}
                </li>
                {index === 0 && crumbs.length > 2 && (
                  <li className="top-bar-more" aria-hidden="true">
                    <ChevronRightIcon size={14} strokeWidth="2.2" className="top-bar-separator" />
                    <span>…</span>
                  </li>
                )}
              </Fragment>
            );
          })}
        </ol>
      </nav>

      <div className="top-bar-actions">
        {offline || sync === 'failing' ? (
          <span className="top-bar-unsynced">
            <OfflineIcon />
            <span>
              {offline ? 'Offline' : 'Can’t sync'}
              <span className="top-bar-saved"> · saved on this device</span>
            </span>
          </span>
        ) : sync === 'syncing' ? (
          <span className="top-bar-synced">
            <span>Syncing…</span>
          </span>
        ) : (
          <span className="top-bar-synced">
            <SyncedIcon />
            <span className="top-bar-synced-label">Synced</span>
          </span>
        )}
        <Button
          ref={studyAIRef}
          className="top-bar-study-ai"
          data-open={studyAIOpen || undefined}
          data-offline={offline || undefined}
          aria-label={offline ? 'Study AI is offline' : studyAIOpen ? 'Close Study AI' : 'Open Study AI'}
          onClick={onStudyAI}
        >
          <StudyAIIcon />
          <span>Study AI</span>
        </Button>
        <Link to="/settings" state={openedOverApp} className="top-bar-profile" aria-label="Profile and settings">
          <ProfileIcon />
        </Link>
      </div>
    </header>
  );
}

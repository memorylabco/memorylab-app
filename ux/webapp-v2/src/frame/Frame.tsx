import { useEffect, useRef, useState } from 'react';
import { Outlet, useNavigate } from 'react-router';
import { Dialog } from '../components/Dialog';
import { NewDeck } from '../decks/NewDeck';
import { crumbsFor } from './crumbs';
import type { FrameData } from './frameData';
import { usePlace } from './place';
import { useFrameShortcuts } from './shortcuts';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import './Frame.css';

// Hiding the sidebar is kept per browser, so it stays hidden across reloads.
const hiddenKey = 'memorylab-sidebar-hidden';

function storedHidden() {
  try {
    return localStorage.getItem(hiddenKey) === 'true';
  } catch {
    return false;
  }
}

function storeHidden(hidden: boolean) {
  try {
    if (hidden) localStorage.setItem(hiddenKey, 'true');
    else localStorage.removeItem(hiddenKey);
  } catch {
    // It still applies until the page closes.
  }
}

type FrameDialog = 'search' | 'new-deck';

export function Frame({ data }: { data: FrameData }) {
  const place = usePlace();
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(storedHidden);
  const [dialog, setDialog] = useState<FrameDialog | null>(null);
  const [studyAIOpen, setStudyAIOpen] = useState(false);
  const hideRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const focusToggle = useRef(false);

  useEffect(() => {
    storeHidden(hidden);
    if (!focusToggle.current) return;
    focusToggle.current = false;
    (hidden ? showRef : hideRef).current?.focus();
  }, [hidden]);

  const toggleSidebar = () => setHidden((before) => !before);
  const toggleFromButton = () => {
    focusToggle.current = true;
    toggleSidebar();
  };

  // A shortcut leaves an open dialog, and what's entered in it, alone.
  useFrameShortcuts({
    toggleSidebar,
    search: () => setDialog((open) => open ?? 'search'),
    newNote: () => {
      if (dialog === null) navigate('/notes/new');
    },
  });

  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <div className="frame">
      {!hidden && (
        <div className="frame-sidebar">
          <Sidebar
            place={place}
            due={data.due}
            notes={data.notes}
            deckGroups={data.deckGroups}
            pages={data.pages}
            hideRef={hideRef}
            onHide={toggleFromButton}
            onSearch={() => setDialog('search')}
            onNewDeck={() => setDialog('new-deck')}
            onNewPage={() => navigate('/pages/new')}
          />
        </div>
      )}

      <div className="frame-content">
        <TopBar
          crumbs={crumbsFor(place, data)}
          sync={data.sync}
          sidebarHidden={hidden}
          studyAIOpen={studyAIOpen}
          showSidebarRef={showRef}
          onShowSidebar={toggleFromButton}
          onSearch={() => setDialog('search')}
          onStudyAI={() => setStudyAIOpen(!studyAIOpen)}
        />
        <div className="frame-body">
          <main className="frame-main">
            <Outlet />
          </main>
          {studyAIOpen && (
            <aside aria-label="Study AI" className="frame-study-ai">
              <h2>Study AI</h2>
              {data.sync === 'offline' && <p>Study AI needs a connection.</p>}
            </aside>
          )}
        </div>
      </div>

      <Dialog title="Search" open={dialog === 'search'} onOpenChange={closeDialog} size="lg">
        <input
          type="search"
          className="frame-search-field"
          aria-label="Search notes, decks and pages"
          placeholder="Search notes, decks and pages"
          autoFocus
        />
      </Dialog>
      {dialog === 'new-deck' && <NewDeck onClose={() => setDialog(null)} />}
    </div>
  );
}

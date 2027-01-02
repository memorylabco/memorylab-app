import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Outlet, useNavigate } from 'react-router';
import { useAi } from '../ai/useAi';
import { useAuth } from '../auth/AuthProvider';
import { NewDeck } from '../decks/NewDeck';
import { newNotePath } from '../notes/newNote';
import { QuizProvider } from '../quiz/QuizProvider';
import { SearchDialog } from '../search/SearchDialog';
import { useStorage } from '../storage/StorageProvider';
import { screenNow, type EarlyQuestion } from '../studyAi/screenContext';
import { StudyAi } from '../studyAi/StudyAi';
import { useUnsavedText } from '../update/typedText';
import { crumbsFor, kindOf } from './crumbs';
import { drawAtOnce } from './DrawAtOnceLink';
import type { FrameData } from './frameData';
import { usePlace } from './place';
import { useScreenLocation } from './screenLocation';
import { useKindTitle } from './screenTitle';
import { somethingOpen, useFrameShortcuts } from './shortcuts';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { useNarrowerThan } from './windowWidth';
import '../components/dialog.css';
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

// The sidebar, a 624 px screen and Study AI fit side by side from this width.
const widthForAll = 1280;

type FrameDialog = 'search' | 'new-deck';

export function Frame({ data }: { data: FrameData }) {
  const place = usePlace();
  useKindTitle(kindOf(place));
  const navigate = useNavigate();
  const ai = useAi();
  const storage = useStorage();
  const userId = useAuth().user?.id ?? '';
  const [hidden, setHidden] = useState(storedHidden);
  const [dialog, setDialog] = useState<FrameDialog | null>(null);
  const [studyAIOpen, setStudyAIOpen] = useState(false);
  // A thread to show in Study AI, such as a quiz's; a new object each time, so the same thread opens again.
  const [studyAiThread, setStudyAiThread] = useState<{ id: string } | null>(null);
  // A question to ask, such as the search's; cleared when the panel closes, so it's asked once.
  const [studyAiQuestion, setStudyAiQuestion] = useState<EarlyQuestion | null>(null);
  // Text left in Study AI as it last closed, which it opens with.
  const [studyAiText, setStudyAiText] = useState('');
  useUnsavedText(!studyAIOpen && studyAiText !== '');
  const unsent = useRef<(() => string) | null>(null);
  // The visit the sidebar was shown over, so going anywhere closes it.
  const [shownOver, setShownOver] = useState<string | null>(null);
  const visit = useScreenLocation().key;
  const narrow = useNarrowerThan(widthForAll);
  const sidebarGivesWay = studyAIOpen && narrow;
  const docked = !hidden && !sidebarGivesWay;
  if (shownOver !== null && !(sidebarGivesWay && shownOver === visit)) setShownOver(null);
  const hideRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const studyAiRef = useRef<HTMLButtonElement>(null);
  const focusStudyAi = useRef(false);
  const focusToggle = useRef(false);
  const overRef = useRef<HTMLDivElement>(null);
  const focusedBefore = useRef<Element | null>(null);

  useEffect(() => {
    storeHidden(hidden);
    if (!focusToggle.current) return;
    focusToggle.current = false;
    (hidden ? showRef : hideRef).current?.focus();
  }, [hidden]);

  useLayoutEffect(() => {
    if (!studyAIOpen) return;
    const page = document.documentElement;
    page.dataset.studyAiOpen = '';
    return () => void delete page.dataset.studyAiOpen;
  }, [studyAIOpen]);

  useLayoutEffect(() => {
    if (!focusStudyAi.current) return;
    focusStudyAi.current = false;
    // The top bar can have scrolled out of sight.
    studyAiRef.current?.focus({ preventScroll: true });
  }, [studyAIOpen]);

  // The dialog would give focus back even after the screen its link opened, or the search, has taken it.
  const over = shownOver !== null;
  useEffect(() => {
    if (over) return;
    const before = focusedBefore.current;
    focusedBefore.current = null;
    if (!before || dialog !== null || (document.activeElement !== document.body && !overRef.current?.contains(document.activeElement))) return;
    (before instanceof HTMLElement && before !== document.body && before.isConnected ? before : showRef.current)?.focus();
  }, [over]);

  const toggleSidebar = () => {
    if (!sidebarGivesWay) setHidden((before) => !before);
    else if (shownOver !== null) setShownOver(null);
    else {
      focusedBefore.current = document.activeElement;
      setShownOver(visit);
    }
  };
  const toggleFromButton = () => {
    focusToggle.current = !sidebarGivesWay;
    toggleSidebar();
  };

  const openDialog = (next: FrameDialog) => {
    setShownOver(null);
    setDialog((open) => open ?? next);
  };

  // A shortcut leaves an open dialog, and what's entered in it, alone.
  useFrameShortcuts({
    toggleSidebar: () => {
      if (!sidebarGivesWay || over || !somethingOpen()) toggleSidebar();
    },
    search: () => openDialog('search'),
    newNote: () => {
      // The sidebar shown over the screen is a dialog, and says N starts a note.
      if (!somethingOpen(overRef.current)) navigate(newNotePath(), drawAtOnce);
    },
  });

  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  const openStudyAiThread = (id: string) => {
    setStudyAiThread({ id });
    setStudyAIOpen(true);
  };

  const askStudyAi = (text: string, thread: string | null = null) => {
    setStudyAiQuestion({ text, thread, screen: screenNow(storage, userId, place) });
    setStudyAIOpen(true);
  };

  const closeStudyAi = () => {
    setStudyAiText(unsent.current?.() ?? '');
    setStudyAIOpen(false);
    setStudyAiQuestion(null);
    focusStudyAi.current = true;
  };

  const sidebar = (
    <Sidebar
      place={place}
      due={data.due}
      notes={data.notes}
      deckGroups={data.deckGroups}
      pages={data.pages}
      hideRef={hideRef}
      onHide={toggleFromButton}
      onSearch={() => openDialog('search')}
      onNewDeck={() => openDialog('new-deck')}
      onNewPage={() => navigate('/pages/new', drawAtOnce)}
    />
  );

  const frame = (
    <div className="frame">
      <a
        href="#main"
        className="frame-skip"
        onClick={(event) => {
          // Followed, the link would be a visit of its own to go Back from.
          event.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to content
      </a>
      {docked && <div className="frame-sidebar">{sidebar}</div>}
      <BaseDialog.Root open={over} onOpenChange={(open) => !open && setShownOver(null)}>
        <BaseDialog.Portal>
          <BaseDialog.Backdrop className="ml-dialog-backdrop" />
          <BaseDialog.Popup ref={overRef} finalFocus={false} className="frame-sidebar-over" aria-label="Sidebar">
            {sidebar}
          </BaseDialog.Popup>
        </BaseDialog.Portal>
      </BaseDialog.Root>

      <div className="frame-content">
        <TopBar
          crumbs={crumbsFor(place, data)}
          sync={data.sync}
          sidebarHidden={!docked}
          studyAIOpen={studyAIOpen}
          showSidebarRef={showRef}
          studyAIRef={studyAiRef}
          onShowSidebar={toggleFromButton}
          onSearch={() => openDialog('search')}
          onStudyAI={() => setStudyAIOpen(true)}
        />
        <main ref={mainRef} id="main" tabIndex={-1} className="frame-main">
          <Outlet />
        </main>
      </div>
      {studyAIOpen && (
        <div className="frame-study-ai">
          <StudyAi
            place={place}
            online={ai === 'on' && data.sync !== 'offline'}
            thread={studyAiThread}
            question={studyAiQuestion}
            initial={studyAiText}
            unsent={unsent}
            onAsk={(text) => askStudyAi(text, studyAiThread?.id)}
            onClose={closeStudyAi}
          />
        </div>
      )}

      <SearchDialog open={dialog === 'search'} onOpenChange={closeDialog} aiOff={ai === 'off'} studyAiOnline={data.sync !== 'offline'} onAskStudyAi={askStudyAi} />
      {dialog === 'new-deck' && <NewDeck onClose={() => setDialog(null)} />}
    </div>
  );

  return <QuizProvider onOpenThread={openStudyAiThread}>{frame}</QuizProvider>;
}

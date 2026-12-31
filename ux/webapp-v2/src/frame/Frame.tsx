import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { NewDeck } from '../decks/NewDeck';
import { newNotePath } from '../notes/newNote';
import { QuizProvider } from '../quiz/QuizProvider';
import { SearchDialog } from '../search/SearchDialog';
import { useStorage } from '../storage/StorageProvider';
import { screenToSend, type EarlyQuestion } from '../studyAi/screenContext';
import { nothingEarly, putBack, StudyAiLoading, type Early } from '../studyAi/StudyAiLoading';
import { useUnsavedText } from '../update/typedText';
import { crumbsFor, kindOf } from './crumbs';
import { drawAtOnce } from './DrawAtOnceLink';
import type { FrameData } from './frameData';
import { usePlace } from './place';
import { useKindTitle } from './screenTitle';
import { somethingOpen, useFrameShortcuts } from './shortcuts';
import { Sidebar } from './Sidebar';
import { StudyAiBoundary } from './StudyAiBoundary';
import { TopBar } from './TopBar';
import { useNarrowerThan } from './windowWidth';
import '../components/dialog.css';
import './Frame.css';

const loadStudyAiPanel = () =>
  lazy(() => import('../studyAi/StudyAiPanel').then((module) => ({ default: module.StudyAiPanel })));

// A lazy component keeps a failed load, so one that failed is replaced to fetch again the next time the panel opens.
let StudyAiPanel = loadStudyAiPanel();
let studyAiPanelFailed = false;

function studyAiPanel() {
  if (studyAiPanelFailed) {
    StudyAiPanel = loadStudyAiPanel();
    studyAiPanelFailed = false;
  }
}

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
  const storage = useStorage();
  const userId = useAuth().user?.id ?? '';
  const [hidden, setHidden] = useState(storedHidden);
  const [dialog, setDialog] = useState<FrameDialog | null>(null);
  const [studyAIOpen, setStudyAIOpen] = useState(false);
  // A thread to show in Study AI, such as a quiz's; a new object each time, so the same thread opens again.
  const [studyAiThread, setStudyAiThread] = useState<{ id: string } | null>(null);
  // A question to ask, such as the search's; cleared when the panel closes, so it's asked once.
  const [studyAiQuestion, setStudyAiQuestion] = useState<EarlyQuestion | null>(null);
  const early = useRef<Early>(nothingEarly());
  // Text left there with no box on the page to hold it, once the panel failed to load or was closed before it had.
  const [earlyLeft, setEarlyLeft] = useState(false);
  useUnsavedText(earlyLeft);
  useEffect(() => setEarlyLeft(early.current.text !== ''));
  // The visit the sidebar was shown over, so going anywhere closes it.
  const [shownOver, setShownOver] = useState<string | null>(null);
  const visit = useLocation().key;
  const narrow = useNarrowerThan(widthForAll);
  const sidebarGivesWay = studyAIOpen && narrow;
  const docked = !hidden && !sidebarGivesWay;
  if (shownOver !== null && !(sidebarGivesWay && shownOver === visit)) setShownOver(null);
  const hideRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const studyAiRef = useRef<HTMLButtonElement>(null);
  const focusToggle = useRef(false);
  const overRef = useRef<HTMLDivElement>(null);
  const focusedBefore = useRef<Element | null>(null);

  useEffect(() => {
    storeHidden(hidden);
    if (!focusToggle.current) return;
    focusToggle.current = false;
    (hidden ? showRef : hideRef).current?.focus();
  }, [hidden]);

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
    if (!studyAIOpen) studyAiPanel();
    setStudyAiThread({ id });
    setStudyAIOpen(true);
  };

  const askStudyAi = (text: string, thread: string | null = null) => {
    if (!studyAIOpen) studyAiPanel();
    setStudyAiQuestion({ text, thread, screen: screenToSend(storage, userId, place) });
    setStudyAIOpen(true);
  };

  const closeStudyAi = () => {
    setStudyAIOpen(false);
    setStudyAiQuestion(null);
    studyAiRef.current?.focus();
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
          onStudyAI={() => {
            if (studyAIOpen) return closeStudyAi();
            studyAiPanel();
            setStudyAIOpen(true);
          }}
        />
        <div className="frame-body">
          <main ref={mainRef} id="main" tabIndex={-1} className="frame-main">
            <Outlet />
          </main>
          {studyAIOpen && (
            <div className="frame-study-ai">
              <StudyAiBoundary
                onFail={() => {
                  studyAiPanelFailed = true;
                  // Closing the panel to try again drops the question.
                  putBack(early.current, studyAiQuestion?.text);
                  setEarlyLeft(early.current.text !== '');
                }}
                onClose={closeStudyAi}
              >
                <Suspense
                  fallback={
                    <StudyAiLoading place={place} online={data.sync !== 'offline'} early={early} question={studyAiQuestion?.text} onAsk={(text) => askStudyAi(text, studyAiThread?.id)} />
                  }
                >
                  <StudyAiPanel
                    place={place}
                    online={data.sync !== 'offline'}
                    thread={studyAiThread}
                    question={studyAiQuestion}
                    early={early}
                    onClose={closeStudyAi}
                  />
                </Suspense>
              </StudyAiBoundary>
            </div>
          )}
        </div>
      </div>

      <SearchDialog open={dialog === 'search'} onOpenChange={closeDialog} studyAiOnline={data.sync !== 'offline'} onAskStudyAi={askStudyAi} />
      {dialog === 'new-deck' && <NewDeck onClose={() => setDialog(null)} />}
    </div>
  );

  return <QuizProvider onOpenThread={openStudyAiThread}>{frame}</QuizProvider>;
}

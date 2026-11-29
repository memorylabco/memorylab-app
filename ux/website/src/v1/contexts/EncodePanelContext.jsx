import { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';

export const EncodePanelContext = createContext();

// The encode panel's open/closed state is persisted so a returning user reopens
// it in the same open-or-closed state they left it in, and a brand-new user (no
// stored preference) starts with it open. Only the open/closed flag is stored -
// not the active thread (that is in-session panel state), so a reload always
// opens to a fresh encode landing view. Gated to larger screens: below MUI's
// `md` breakpoint the panel is a full-viewport overlay, so auto-opening (or
// restoring open) would take over the whole app on load - there it always starts
// closed and is never persisted.
const OPEN_STORAGE_KEY = 'encodeSidePanelOpen';
// MUI default `md` breakpoint; matches the panel's own xs/sm 100vw overlay switch.
const SMALL_SCREEN_QUERY = '(max-width: 899.95px)';

const isSmallScreen = () => {
  try {
    return window.matchMedia(SMALL_SCREEN_QUERY).matches;
  } catch {
    return false;
  }
};

// Lazy initial value for activePanel: closed on small screens; otherwise the
// stored preference, defaulting to 'encode' (open) when unset (new user).
const getInitialActivePanel = () => {
  if (isSmallScreen()) return null;
  try {
    return localStorage.getItem(OPEN_STORAGE_KEY) === 'false' ? null : 'encode';
  } catch {
    return 'encode';
  }
};

export const useEncodePanel = () => {
  const context = useContext(EncodePanelContext);
  if (!context) {
    throw new Error('useEncodePanel must be used within EncodePanelProvider');
  }
  return context;
};

/**
 * EncodePanelProvider
 *
 * Provides global state for the side panel (encode + graph views).
 * activePanel: null = closed, 'encode' = AI assistant, 'graph' = note graph.
 *
 * Mention insertion uses an event queue (pendingMentions) rather than a stable
 * ID list. Each addMentionToPanel call appends an entry with a unique key, so
 * the same item can be re-added after the user removes it from the input.
 * Consumers call consumeMention(key) after inserting the chip to clear the event.
 */
export const EncodePanelProvider = ({ children }) => {
  const [activePanel, setActivePanel] = useState(getInitialActivePanel); // null | 'encode' | 'graph'
  const [graphFocusedNoteId, setGraphFocusedNoteId] = useState(null);
  const [pendingMentions, setPendingMentions] = useState([]);
  const [pendingMessage, setPendingMessage] = useState(null);
  const [pendingThreadId, setPendingThreadId] = useState(null);
  const [pendingNewSession, setPendingNewSession] = useState(false);
  const keyCounter = useRef(0);

  // Persist only real user toggles of the open/closed state, on larger screens.
  // The ref compare skips the initial value: writing the default on mount would
  // turn "user never chose" into a stored "chose open", losing that distinction
  // (and would pollute other origins that mount this provider, e.g. the
  // marketing site). It also makes this StrictMode-safe - a double-invoked mount
  // effect still sees no change. A small-screen session never writes, so a
  // widescreen preference is preserved.
  const isPanelOpen = activePanel !== null;
  const persistedOpenRef = useRef(isPanelOpen);
  useEffect(() => {
    if (isPanelOpen === persistedOpenRef.current) return;
    persistedOpenRef.current = isPanelOpen;
    if (isSmallScreen()) return;
    try {
      localStorage.setItem(OPEN_STORAGE_KEY, String(isPanelOpen));
    } catch {
      // storage unavailable (private mode/quota) - preference just won't persist
    }
  }, [isPanelOpen]);

  const addMentionToPanel = useCallback((item) => {
    if (!item?.id) return;
    const key = ++keyCounter.current;
    setPendingMentions(prev => [...prev, { item, key }]);
  }, []);

  const consumeMention = useCallback((key) => {
    setPendingMentions(prev => prev.filter(m => m.key !== key));
  }, []);

  const openEncodePanel = useCallback((item = null) => {
    if (item) addMentionToPanel(item);
    setActivePanel('encode');
  }, [addMentionToPanel]);

  const openEncodePanelWithMessage = useCallback((message) => {
    setPendingMessage(message);
    setActivePanel('encode');
  }, []);

  const consumePendingMessage = useCallback(() => {
    setPendingMessage(null);
  }, []);

  const openEncodePanelWithThread = useCallback((threadId) => {
    setPendingThreadId(threadId);
    setActivePanel('encode');
  }, []);

  const consumePendingThread = useCallback(() => {
    setPendingThreadId(null);
  }, []);

  // Open the panel on a fresh new-thread (landing) view. The panel is a
  // persistent singleton that retains its last active thread, so simply
  // opening it (openEncodePanel) would reshow that thread - a new-thread
  // request needs an explicit reset the panel consumes via handleNewSession.
  const openEncodePanelNewThread = useCallback(() => {
    setPendingNewSession(true);
    setActivePanel('encode');
  }, []);

  const consumePendingNewSession = useCallback(() => {
    setPendingNewSession(false);
  }, []);

  const openGraphPanel = useCallback((noteId = null) => {
    if (noteId !== null) setGraphFocusedNoteId(noteId);
    setActivePanel('graph');
  }, []);

  const clearGraphFocus = useCallback(() => {
    setGraphFocusedNoteId(null);
  }, []);

  /**
   * Switch between panel views without side effects (no mentions, no messages).
   * Used by the tab toggle buttons inside the panel header.
   */
  const switchPanelView = useCallback((panel) => {
    setActivePanel(panel);
  }, []);

  const closePanel = useCallback(() => {
    setActivePanel(null);
  }, []);

  return (
    <EncodePanelContext.Provider
      value={{
        activePanel,
        isPanelOpen,
        isOpen: activePanel === 'encode', // backward compat
        graphFocusedNoteId,
        pendingMentions,
        pendingMessage,
        pendingThreadId,
        pendingNewSession,
        openEncodePanel,
        openEncodePanelWithMessage,
        openEncodePanelWithThread,
        openEncodePanelNewThread,
        openGraphPanel,
        clearGraphFocus,
        switchPanelView,
        consumePendingMessage,
        consumePendingThread,
        consumePendingNewSession,
        closePanel,
        closeEncodePanel: closePanel, // backward compat alias
        closeGraphPanel: closePanel,  // alias
        addMentionToPanel,
        consumeMention,
      }}
    >
      {children}
    </EncodePanelContext.Provider>
  );
};

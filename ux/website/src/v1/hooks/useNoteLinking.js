import { useState, useCallback, useMemo, useRef } from 'react';
import { useNoteModal } from '../contexts/NoteModalContext';
import { useNoteLinkingContext } from '../contexts/NoteLinkingContext';

/**
 * useNoteLinking — encapsulates all note-link (wiki [[...]]) state and handlers
 * for any component that embeds an InlineEditor with the WikiLink extension.
 *
 * State is driven by the WikiLink suggestion plugin callbacks (onStart/onUpdate/onExit)
 * rather than manual editor event listeners.
 *
 * Requires NoteLinkingProvider somewhere in the tree. When the provider is absent
 * (e.g. docs simulations), linking degrades gracefully: the search popover shows no
 * results and the create flow logs an error rather than crashing.
 *
 * Create flow (Obsidian-style):
 *   1. User selects "Create" from the search popover or presses Enter with no results.
 *   2. A pending (grey) [[title]] link is inserted in the editor immediately — no modal.
 *   3. When the user clicks the grey link, onNoteLinkClick(null, displayText) fires.
 *   4. CreateNoteModal opens with the pending title pre-filled.
 *   5. On submit, handleCreateLinkedNoteSubmit(data, editor) resolves the pending link
 *      in the editor by replacing [[title]] with [[noteId|title]].
 *
 * @returns state and handlers to wire up InlineEditor + NoteLinkSearchPopover + CreateNoteModal
 */
const useNoteLinking = () => {
  const linkingCtx = useNoteLinkingContext();
  const notes = linkingCtx?.notes ?? [];
  const createNote = linkingCtx?.createNote ?? null;
  const { openNoteModal } = useNoteModal();

  const [noteLinkState, setNoteLinkState] = useState(null);
  const [wikiQuery, setWikiQuery] = useState('');
  const [wikiSelectedIndex, setWikiSelectedIndex] = useState(0);

  // Holds the suggestion plugin's command function while the popover is open.
  const commandRef = useRef(null);

  const [createNoteQuery, setCreateNoteQuery] = useState(null);

  const wikiFilteredNotes = useMemo(() => {
    const q = wikiQuery.trim().toLowerCase();
    const all = q
      ? notes.filter(
          (n) =>
            (n.title || '').toLowerCase().includes(q) ||
            (n.content || '').toLowerCase().includes(q),
        )
      : notes;
    return all.slice(0, 20);
  }, [wikiQuery, notes]);

  // Called by WikiLink extension when suggestion becomes active.
  // `query` is non-empty when the cursor re-enters an existing unresolved
  // [[text]] span rather than a freshly typed [[ — seed the filter with it.
  const handleNoteLinkStart = useCallback(({ anchorEl, command, query }) => {
    commandRef.current = command;
    setWikiQuery(query || '');
    setWikiSelectedIndex(0);
    setNoteLinkState({ anchorEl });
  }, []);

  // Called by WikiLink extension when the query text changes.
  const handleNoteLinkUpdate = useCallback(({ query, command }) => {
    if (command) commandRef.current = command;
    setWikiQuery(query);
    setWikiSelectedIndex(0);
  }, []);

  // Called by WikiLink extension when suggestion exits (cursor left, blur, Escape).
  const handleNoteLinkExit = useCallback(() => {
    commandRef.current = null;
    setNoteLinkState(null);
    setWikiQuery('');
  }, []);

  // Select a note from the popover (click or keyboard Enter).
  const handleNoteLinkSelect = useCallback((note) => {
    commandRef.current?.(note);
    // WikiLink suggestion plugin dispatches exit after the command runs,
    // which triggers handleNoteLinkExit to clear state.
  }, []);

  // Called when user clicks "Create new note" in the popover or presses Enter
  // with no results. Inserts a pending (grey) [[title]] link inline — no modal.
  // The modal only opens when the user explicitly clicks the grey link.
  const handleNoteLinkCreateRequest = useCallback((query) => {
    commandRef.current?.({ id: null, title: query });
    // The WikiLink suggestion exits automatically after the command replaces [[query]]
    // with the pending noteLink mark.
  }, []);

  // Called as CreateNoteModal's onSubmit — creates the note, then resolves the
  // pending [[title]] mark in the editor with the new [[noteId|title]] mark.
  // `editor` is passed by the parent component (InlineNoteInput or RevisionNoteEditor)
  // since the hook does not hold a reference to the editor instance.
  const handleCreateLinkedNoteSubmit = useCallback(async (data, editor, keepOpen = false) => {
    const title = createNoteQuery;
    if (!createNote) {
      console.error('useNoteLinking: NoteLinkingProvider is not mounted — cannot create linked notes.');
      if (!keepOpen) setCreateNoteQuery(null);
      return null;
    }
    const newNote = await createNote(data);
    if (newNote && editor && title !== null) {
      editor.commands.replacePendingNoteLinks({ title, noteId: newNote.id });
    }
    if (!keepOpen) setCreateNoteQuery(null);
    return newNote;
  }, [createNote, createNoteQuery]);

  // Called on modal cancel — cleans up without creating anything.
  const handleNoteLinkCreateCancel = useCallback(() => {
    setCreateNoteQuery(null);
  }, []);

  // Keyboard navigation while the popover is open.
  // Called by the WikiLink extension's onKeyDown; return true to consume the event.
  const handleNoteLinkKeyDown = useCallback(
    ({ event }) => {
      const maxIndex = wikiQuery.trim() ? wikiFilteredNotes.length : wikiFilteredNotes.length - 1;
      if (event.key === 'ArrowDown') {
        setWikiSelectedIndex((i) => (i >= maxIndex ? 0 : i + 1));
        return true;
      }
      if (event.key === 'ArrowUp') {
        setWikiSelectedIndex((i) => (i <= 0 ? maxIndex : i - 1));
        return true;
      }
      if (event.key === 'Enter') {
        if (wikiSelectedIndex >= wikiFilteredNotes.length && wikiQuery.trim()) {
          handleNoteLinkCreateRequest(wikiQuery);
          return true;
        }
        const note = wikiFilteredNotes[wikiSelectedIndex];
        if (note) {
          commandRef.current?.(note);
          return true;
        }
        return false;
      }
      return false;
    },
    [wikiFilteredNotes, wikiSelectedIndex, wikiQuery, handleNoteLinkCreateRequest],
  );

  // Open the note modal when a resolved note-link span is clicked.
  // When noteId is null (pending link), open the create modal instead.
  const handleNoteLinkClick = useCallback(
    (noteId, displayText) => {
      if (noteId) {
        const note = notes.find((n) => n.id === noteId);
        if (note) openNoteModal({ note });
      } else {
        // Pending link clicked — open create modal with the pending title pre-filled.
        setCreateNoteQuery(displayText ?? '');
      }
    },
    [notes, openNoteModal],
  );

  return {
    noteLinkState,
    wikiQuery,
    wikiSelectedIndex,
    wikiFilteredNotes,
    createNoteQuery,
    handleNoteLinkStart,
    handleNoteLinkUpdate,
    handleNoteLinkExit,
    handleNoteLinkSelect,
    handleNoteLinkKeyDown,
    handleNoteLinkClick,
    handleNoteLinkCreateRequest,
    handleCreateLinkedNoteSubmit,
    handleNoteLinkCreateCancel,
    setWikiSelectedIndex,
  };
};

export default useNoteLinking;

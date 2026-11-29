import { useState, useRef, useCallback, useEffect } from 'react';
import { inlineSuggestionKey } from '../extensions/InlineSuggestion';

/**
 * useInlineCoWriter
 * Manages the inline AI suggestion decoration, bar visibility/position,
 * and accept / reject / regenerate actions.
 *
 * Requires the InlineSuggestion extension to be registered on the editor.
 *
 * @param {Object}   options
 * @param {Object}   options.editor          - Tiptap editor instance (may be null on mount)
 * @param {Object}   options.editorRootRef   - Ref to the editor's root DOM element
 * @param {Function} options.onContentSave   - Auto-save callback; returned as wrappedOnContentSave
 *                                             (gated — no-ops while a suggestion is pending)
 * @param {Function} options.onRegenerate    - ({ fromPos, toPos, prompt, selectedText }) =>
 *                                             Promise<{ fromPos, toPos } | null>
 *                                             Caller replaces [fromPos, toPos] with new content
 *                                             and returns the new range, or null on failure.
 *
 * @returns {{
 *   wrappedOnContentSave: Function,
 *   isSuggestionBarOpen:  boolean,
 *   suggestionBarPos:     { top: number, left: number } | null,
 *   isRegenerating:       boolean,
 *   openSuggestionBar:    (fromPos, toPos, { prompt, selectedText, originalText? }) => void,
 *   handleAccept:         () => void,
 *   handleReject:         () => void,
 *   handleRegenerateInline: () => Promise<void>,
 * }}
 */
export const useInlineCoWriter = ({ editor, editorRootRef, onContentSave, onRegenerate }) => {
  // Blocks auto-save while a suggestion is awaiting user decision
  const isSuggestionPendingRef = useRef(false);

  // Internal suggestion context — not needed for rendering
  const pendingMetaRef = useRef(null);        // { prompt, selectedText }
  const pendingOriginalTextRef = useRef(null); // text to restore on reject (bubble-menu flow)

  // State that drives InlineSuggestionBar rendering
  const [isSuggestionBarOpen, setIsSuggestionBarOpen] = useState(false);
  const [suggestionBarPos, setSuggestionBarPos] = useState(null);
  const [isRegenerating, setIsRegenerating] = useState(false);

  // Stable refs for callbacks to avoid stale closures in effects
  const onContentSaveRef = useRef(onContentSave);
  useEffect(() => { onContentSaveRef.current = onContentSave; }, [onContentSave]);

  const onRegenerateRef = useRef(onRegenerate);
  useEffect(() => { onRegenerateRef.current = onRegenerate; }, [onRegenerate]);

  // Wrapped auto-save — paused while a suggestion is pending
  const wrappedOnContentSave = useCallback((json) => {
    if (isSuggestionPendingRef.current) return;
    onContentSaveRef.current?.(json);
  }, []);

  // Recompute bar position from plugin state
  const recomputeSuggestionBarPos = useCallback(() => {
    if (!editor || !editorRootRef.current) return;
    const pluginState = inlineSuggestionKey.getState(editor.state);
    const range = pluginState?.range;
    if (!range) return;
    try {
      const containerRect = editorRootRef.current.getBoundingClientRect();
      const endCoords   = editor.view.coordsAtPos(Math.max(0, range.to - 1));
      const startCoords = editor.view.coordsAtPos(range.from);
      setSuggestionBarPos({
        top:  endCoords.bottom - containerRect.top + 8,
        left: startCoords.left - containerRect.left,
      });
    } catch {
      // ignore — bar stays at last known position
    }
  }, [editor, editorRootRef]);

  // ResizeObserver — recompute bar position on layout/size changes
  useEffect(() => {
    const el = editorRootRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (isSuggestionBarOpen) recomputeSuggestionBarPos();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [isSuggestionBarOpen, recomputeSuggestionBarPos, editorRootRef]);

  // Recompute bar position on editor content updates (text reflow while pending)
  useEffect(() => {
    if (!editor || !isSuggestionBarOpen) return;
    editor.on('update', recomputeSuggestionBarPos);
    return () => editor.off('update', recomputeSuggestionBarPos);
  }, [editor, isSuggestionBarOpen, recomputeSuggestionBarPos]);

  const closeSuggestionBar = useCallback(() => {
    isSuggestionPendingRef.current = false;
    pendingMetaRef.current = null;
    pendingOriginalTextRef.current = null;
    setIsSuggestionBarOpen(false);
    setSuggestionBarPos(null);
  }, []);

  // Keep React state in sync with plugin state — close the bar if the suggestion
  // range is cleared by an external event (e.g. undo removes the AI-inserted text).
  useEffect(() => {
    if (!editor || !isSuggestionBarOpen) return;
    const onTransaction = () => {
      const pluginState = inlineSuggestionKey.getState(editor.state);
      if (!pluginState?.range) {
        closeSuggestionBar();
      }
    };
    editor.on('transaction', onTransaction);
    return () => editor.off('transaction', onTransaction);
  }, [editor, isSuggestionBarOpen, closeSuggestionBar]);

  /**
   * openSuggestionBar
   * Highlights the suggestion range and shows the action bar.
   *
   * @param {number} fromPos
   * @param {number} toPos
   * @param {{ prompt: string, selectedText: string, originalText?: string }} meta
   */
  const openSuggestionBar = useCallback((fromPos, toPos, { prompt, selectedText, originalText = null }) => {
    if (!editor) return;
    editor.commands.setInlineSuggestion({ from: fromPos, to: toPos });
    isSuggestionPendingRef.current = true;
    pendingMetaRef.current = { prompt, selectedText };
    pendingOriginalTextRef.current = originalText;
    recomputeSuggestionBarPos();
    setIsSuggestionBarOpen(true);

    // Double-rAF: fires after TipTap's own focus-rAF (which scrolls the cursor
    // into view). At that point we check if the suggestion bar — rendered below
    // the cursor — is fully visible and scroll the nearest scroll container by
    // the exact amount needed if it is not.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!editor || !editorRootRef.current) return;
      const pluginState = inlineSuggestionKey.getState(editor.state);
      if (!pluginState?.range) return;
      try {
        const endCoords = editor.view.coordsAtPos(Math.max(0, pluginState.range.to - 1));
        let el = editorRootRef.current.parentElement;
        while (el) {
          const { overflowY } = window.getComputedStyle(el);
          if (overflowY === 'auto' || overflowY === 'scroll') break;
          el = el.parentElement;
        }
        if (!el) return;
        const parentRect = el.getBoundingClientRect();
        // InlineSuggestionBar is ~56 px tall; add 8 px gap above it
        const barBottom = endCoords.bottom + 8 + 56;
        if (barBottom > parentRect.bottom) {
          el.scrollBy({ top: barBottom - parentRect.bottom + 8 });
        }
      } catch { /* ignore layout errors */ }
    }));
  }, [editor, recomputeSuggestionBarPos, editorRootRef]);

  // Accept: remove highlight; suggestion text stays as plain content.
  // Explicitly save after closing — clearInlineSuggestion fires an update while
  // isSuggestionPendingRef is still true, so the wrappedOnContentSave gate blocks
  // that event. Once the gate opens (closeSuggestionBar), no further update fires.
  const handleAccept = useCallback(() => {
    if (!editor) return;
    editor.commands.clearInlineSuggestion();
    closeSuggestionBar();
    onContentSaveRef.current?.(editor.getJSON());
  }, [editor, closeSuggestionBar]);

  // Reject: delete suggestion text (and restore original text for bubble-menu flow)
  const handleReject = useCallback(() => {
    if (!editor) return;
    const originalText = pendingOriginalTextRef.current;
    if (originalText) {
      editor.commands.rejectAndRestoreInlineSuggestion(originalText);
    } else {
      editor.commands.rejectInlineSuggestion();
    }
    closeSuggestionBar();
  }, [editor, closeSuggestionBar]);

  // Regenerate: keep the existing suggestion visible while awaiting the new one,
  // then replace it in-place. The old decoration stays alive during the request so
  // fromPos/toPos remain valid regardless of where the user scrolls or clicks
  // (setEditable(false) blocks keyboard changes; document content is unchanged).
  const handleRegenerateInline = useCallback(async () => {
    const meta = pendingMetaRef.current;
    const originalText = pendingOriginalTextRef.current;
    if (!editor || !meta || !onRegenerateRef.current) return;

    setIsRegenerating(true);

    const pluginState = inlineSuggestionKey.getState(editor.state);
    if (!pluginState?.range) {
      closeSuggestionBar();
      setIsRegenerating(false);
      return;
    }
    const { from: fromPos, to: toPos } = pluginState.range;

    // Keep old suggestion text and decoration visible — do NOT delete yet.
    // Lock keyboard input so the document stays unchanged during the request.
    editor.setEditable(false);

    try {
      const result = await onRegenerateRef.current({
        fromPos,
        toPos,
        prompt: meta.prompt,
        selectedText: meta.selectedText,
      });

      if (result) {
        // onRegenerate has already replaced [fromPos, toPos] with new content.
        openSuggestionBar(result.fromPos, result.toPos, {
          prompt: meta.prompt,
          selectedText: meta.selectedText,
          originalText,
        });
      } else {
        // No new content — remove the old suggestion and close.
        editor.commands.rejectInlineSuggestion();
        closeSuggestionBar();
      }
    } catch {
      editor.commands.rejectInlineSuggestion();
      closeSuggestionBar();
    } finally {
      editor.setEditable(true);
      setIsRegenerating(false);
    }
  }, [editor, openSuggestionBar, closeSuggestionBar]);

  return {
    wrappedOnContentSave,
    isSuggestionBarOpen,
    suggestionBarPos,
    isRegenerating,
    openSuggestionBar,
    handleAccept,
    handleReject,
    handleRegenerateInline,
  };
};

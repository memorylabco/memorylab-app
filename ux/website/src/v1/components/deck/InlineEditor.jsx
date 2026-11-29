import { useMemo, useRef, useEffect, useState, useCallback } from 'react';
import { Box } from '@mui/material';
import { useEditor, EditorContent } from '@tiptap/react';
import Placeholder from '@tiptap/extension-placeholder';
import { Extension } from '@tiptap/core';
import AIAssistantPopover from '../ai/AIAssistantPopover';
import { useWritingAssistance } from '../../contexts/WritingAssistanceContext';
import { InlineSuggestion, inlineSuggestionKey } from '../../pages/components/editor/extensions/InlineSuggestion';
import InlineSuggestionBar from '../../pages/components/editor/InlineSuggestionBar';
import { useInlineCoWriter } from '../../pages/components/editor/hooks/useInlineCoWriter';
import { createVirtualAnchor } from '../../pages/components/editor/utils/createVirtualAnchor';
import { proseMirrorContentSx } from '../../pages/components/editor/styles/proseMirrorSx';
import { NoteLink } from './extensions/NoteLink';
import { WikiLink } from './extensions/WikiLink';
import { noteContentExtensions, toNoteEditorContent } from './extensions/noteContent';
// import BubbleMenuToolbar from '../../pages/components/editor/bubbleMenu/BubbleMenuToolbar';

/**
 * InlineEditor - Tiptap rich-text editor with markdown I/O and built-in AI co-writer.
 *
 * @param {string}   props.initialContent              - Markdown string to load on mount
 * @param {Function} props.onChange                    - Called with markdown string on every update
 * @param {string}   props.placeholder                 - Placeholder text
 * @param {Function} props.onEditorReady               - Called with the Tiptap editor instance once initialised
 * @param {Function} props.getContext                  - Optional: () => string — extra context prepended to editor text when building AI prompt (e.g. note title)
 * @param {Function} props.onAIOpenChange              - Optional: (isOpen: boolean) => void — notifies parent when AI popover opens/closes
 * @param {Function} props.onNoteLinkStart    - Optional: ({ anchorEl, command, query }) => void — suggestion activated
 * @param {Function} props.onNoteLinkUpdate   - Optional: ({ query }) => void — query text changed
 * @param {Function} props.onNoteLinkExit     - Optional: () => void — suggestion deactivated
 * @param {Function} props.onNoteLinkKeyDown  - Optional: ({ event }) => boolean — key pressed while active; return true to consume
 * @param {Function} props.onNoteLinkClick    - Optional: (noteId: string) => void — rendered note-link span clicked
 * @param {number}   props.px                 - Horizontal padding (default 4)
 */
const InlineEditor = ({
  initialContent,
  onChange,
  placeholder = 'Start writing, \'/\' for co-writer...',
  onEditorReady,
  getContext,
  onAIOpenChange,
  onNoteLinkStart,
  onNoteLinkUpdate,
  onNoteLinkExit,
  onNoteLinkKeyDown,
  onNoteLinkClick,
  px = 4
}) => {
  const generateWritingAssistance = useWritingAssistance();
  const onChangeRef = useRef(onChange);
  const isReadyRef = useRef(false);
  const onAIOpenChangeRef = useRef(onAIOpenChange);
  const onNoteLinkStartRef = useRef(onNoteLinkStart);
  const onNoteLinkUpdateRef = useRef(onNoteLinkUpdate);
  const onNoteLinkExitRef = useRef(onNoteLinkExit);
  const onNoteLinkKeyDownRef = useRef(onNoteLinkKeyDown);
  const onNoteLinkClickRef = useRef(onNoteLinkClick);

  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => { onAIOpenChangeRef.current = onAIOpenChange; }, [onAIOpenChange]);
  useEffect(() => { onNoteLinkStartRef.current = onNoteLinkStart; }, [onNoteLinkStart]);
  useEffect(() => { onNoteLinkUpdateRef.current = onNoteLinkUpdate; }, [onNoteLinkUpdate]);
  useEffect(() => { onNoteLinkExitRef.current = onNoteLinkExit; }, [onNoteLinkExit]);
  useEffect(() => { onNoteLinkKeyDownRef.current = onNoteLinkKeyDown; }, [onNoteLinkKeyDown]);
  useEffect(() => { onNoteLinkClickRef.current = onNoteLinkClick; }, [onNoteLinkClick]);

  // AI popover state
  const slashPosRef = useRef(null);
  const lastPromptRef = useRef('');
  const [isAIOpen, setIsAIOpen] = useState(false);
  const [aiAnchorEl, setAiAnchorEl] = useState(null);

  // Ref to the editor root element — for InlineSuggestionBar positioning
  const editorRootRef = useRef(null);

  // Assigned each render so the extension closure always sees the current value
  const internalSlashHandlerRef = useRef(null);
  internalSlashHandlerRef.current = ({ anchorEl, slashPos }) => {
    slashPosRef.current = slashPos;
    setAiAnchorEl(anchorEl);
    setIsAIOpen(true);
  };

  // Defined once — extension closure stays fresh via internalSlashHandlerRef
  const SlashAIExtension = useMemo(() => Extension.create({
    name: 'slashAI',
    addKeyboardShortcuts() {
      return {
        '/': () => {
          const { $from } = this.editor.state.selection;
          const isAtStart = $from.parentOffset === 0;
          const textBefore = $from.parent.textContent.slice(0, $from.parentOffset);
          if (isAtStart || textBefore.endsWith(' ')) {
            const pos = $from.pos;
            // Insert "/" explicitly before opening the popover.
            // Returning true (preventDefault) suppresses the browser's own "/" insertion,
            // so this avoids a race where React's microtask renders the popover and moves
            // focus to AIInputRow before the browser's keypress event fires.
            this.editor.commands.insertContent('/');
            internalSlashHandlerRef.current({
              anchorEl: createVirtualAnchor(this.editor.view, pos),
              slashPos: pos,
            });
            return true;
          }
          return false; // "/" typed mid-word — let it through
        }
      };
    }
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // WikiLink extension: uses @tiptap/suggestion to handle [[ trigger, cursor
  // re-entry, query tracking, and exit detection on every transaction.
  // Closures stay fresh via refs updated each render.
  const WikiLinkExtension = useMemo(
    () =>
      WikiLink.configure({
        onStart: (props) => onNoteLinkStartRef.current?.(props),
        onUpdate: (props) => onNoteLinkUpdateRef.current?.(props),
        onExit: () => onNoteLinkExitRef.current?.(),
        onKeyDown: (props) => onNoteLinkKeyDownRef.current?.(props) || false,
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Configured once — closure stays fresh via onNoteLinkClickRef
  const NoteLinkExtension = useMemo(
    () => NoteLink.configure({ onNoteLinkClick: (noteId, displayText) => onNoteLinkClickRef.current?.(noteId, displayText) }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const editor = useEditor({
    extensions: noteContentExtensions({
      noteLink: NoteLinkExtension,
      editing: [
        Placeholder.configure({
          placeholder,
          emptyEditorClass: 'is-editor-empty',
          emptyNodeClass: 'is-empty'
        }),
        InlineSuggestion,
        SlashAIExtension,
        WikiLinkExtension,
      ],
    }),
    content: toNoteEditorContent(initialContent),
    contentType: 'markdown',
    autofocus: 'end',
    onCreate: () => {
      isReadyRef.current = true;
    },
    onUpdate: ({ editor }) => {
      if (!isReadyRef.current) return;
      if (onChangeRef.current) {
        onChangeRef.current(editor.getMarkdown());
      }
    },
    onDestroy: () => {
      isReadyRef.current = false;
    }
  });

  useEffect(() => {
    if (editor && onEditorReady) {
      onEditorReady(editor);
    }
  }, [editor]); // eslint-disable-line react-hooks/exhaustive-deps

  // Regenerate: replaces [fromPos, toPos] with new markdown content and returns new range.
  const onRegenerate = useCallback(async ({ fromPos, toPos, prompt }) => {
    if (!editor) return null;
    try {
      const parts = [getContext?.(), editor.getText()].filter(Boolean);
      const response = await generateWritingAssistance({ context: parts.join('\n'), userPrompt: prompt });
      if (!response.success || !response.content) return null;
      // Re-read positions from plugin state — the captured fromPos/toPos may be stale
      // if the document changed (e.g. undo) while awaiting the response.
      const pluginState = inlineSuggestionKey.getState(editor.state);
      if (!pluginState?.range) return null;
      const { from, to } = pluginState.range;
      editor.chain()
        .deleteRange({ from, to })
        .insertContentAt(from, response.content, { contentType: 'markdown' })
        .focus()
        .run();
      const $sel = editor.state.doc.resolve(editor.state.selection.from);
      const newToPos = $sel.depth >= 1 ? $sel.after(1) : editor.state.selection.from;
      return { fromPos: from, toPos: newToPos };
    } catch {
      return null;
    }
  }, [editor, getContext, generateWritingAssistance]);

  const {
    isSuggestionBarOpen,
    suggestionBarPos,
    isRegenerating,
    openSuggestionBar,
    handleAccept,
    handleReject,
    handleRegenerateInline,
  } = useInlineCoWriter({
    editor,
    editorRootRef,
    onContentSave: null, // InlineEditor uses onChange, not a save callback
    onRegenerate,
  });

  // Apply the AI-generated content at the slash position and open the suggestion bar.
  // The "/" was explicitly inserted by the extension, so delete it before inserting content.
  const handleAIApply = (content) => {
    if (!editor) return;
    const fromPos = slashPosRef.current;
    editor.chain()
      .deleteRange({ from: fromPos, to: fromPos + 1 })
      .insertContentAt(fromPos, content, { contentType: 'markdown' })
      .focus()
      .run();
    // The slash position (fromPos) lands inside the first inserted node after insertion
    // (it was the position after the paragraph's opening token; after the paragraph is
    // replaced by a block node like an orderedList, it's after the orderedList's opening
    // token). before(1) gives the position BEFORE that opening token, so deleteRange
    // covers the full node including its opening/closing tokens on regeneration.
    // after(1) gives the position AFTER the last inserted node's closing token.
    const $from = editor.state.doc.resolve(fromPos);
    const $sel = editor.state.doc.resolve(editor.state.selection.from);
    const expandedFrom = $from.depth >= 1 ? $from.before(1) : fromPos;
    const expandedTo = $sel.depth >= 1 ? $sel.after(1) : editor.state.selection.from;
    openSuggestionBar(expandedFrom, expandedTo, { prompt: lastPromptRef.current, selectedText: '' });
    slashPosRef.current = null;
  };

  const handleAIGenerate = async (prompt) => {
    lastPromptRef.current = prompt;
    const parts = [getContext?.(), editor?.getText()].filter(Boolean);
    return generateWritingAssistance({ context: parts.join('\n'), userPrompt: prompt });
  };

  const handleAIClose = () => {
    setIsAIOpen(false);
    setAiAnchorEl(null);
    slashPosRef.current = null;
    // Restore focus explicitly — AIAssistantPopover uses disableRestoreFocus
    // to prevent MUI's FocusTrap from scrolling the contenteditable to the top.
    editor?.commands.focus();
  };

  useEffect(() => {
    onAIOpenChangeRef.current?.(isAIOpen || isSuggestionBarOpen);
  }, [isAIOpen, isSuggestionBarOpen]);

  return (
    <>
      <Box
        ref={editorRootRef}
        sx={{
          position: 'relative',
          px,
          pt: 2,
          pb: 2,
          '& p.is-empty::before': {
            color: '#adb5bd',
            content: 'attr(data-placeholder)',
            float: 'left',
            height: 0,
            pointerEvents: 'none'
          },
          '& .ProseMirror': {
            ...proseMirrorContentSx,
            minHeight: '120px',
            '& p': (theme) => ({
              marginTop: 0,
              marginBottom: '0.75rem',
              lineHeight: theme.typography.body1.lineHeight,
            }),
            '& p:last-child': {
              marginBottom: 0,
            },
            '& .note-link': {
              color: 'primary.dark',
              cursor: 'pointer',
              '&:hover': { opacity: 0.75 },
            },
            '& .note-link-pending': {
              color: 'text.disabled',
              cursor: 'pointer',
              '&:hover': { color: 'text.secondary' },
            },
            // The bracket is real, always-present text (see NoteLinkBracket in
            // extensions/NoteLink.js) collapsed to zero size by default and
            // revealed via an inline decoration adding note-link-bracket-visible
            // when the cursor is at/inside the link. The visible override can't
            // use `inherit`: the decoration renders as an element nested INSIDE
            // this one (confirmed empirically), so `inherit` would just re-inherit
            // the 0 set here. Pulling the size from the theme (rather than a
            // hardcoded rem value) keeps it correct if the editor's body text
            // size is ever customized away from the theme default.
            '& .note-link-bracket': {
              color: 'text.disabled',
              userSelect: 'none',
              fontSize: 0,
            },
            '& .note-link-bracket-visible': {
              fontSize: (theme) => theme.typography.body1.fontSize,
            },
            // WikiLink's own decoration for [[ ]] actively being typed (before
            // a link is resolved) — always visible, not subject to the
            // collapse/reveal mechanism above.
            '& .note-link-bracket-typing': {
              color: 'text.disabled',
              userSelect: 'none',
            },
          }
        }}
      >
        {/* <BubbleMenuToolbar editor={editor} onAskAI={onAskAI} /> */}
        <EditorContent editor={editor} />

        {isSuggestionBarOpen && (
          <InlineSuggestionBar
            position={suggestionBarPos}
            onAccept={handleAccept}
            onReject={handleReject}
            onRegenerate={handleRegenerateInline}
            isRegenerating={isRegenerating}
          />
        )}
      </Box>

      <AIAssistantPopover
        open={isAIOpen}
        anchorEl={aiAnchorEl}
        onClose={handleAIClose}
        onApply={handleAIApply}
        onGenerate={handleAIGenerate}
      />
    </>
  );
};

export default InlineEditor;

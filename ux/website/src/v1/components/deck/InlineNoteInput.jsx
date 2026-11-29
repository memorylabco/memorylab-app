import React, { useEffect, useRef, useState } from 'react';
import { Box, Paper, TextField, IconButton, Tooltip } from '@mui/material';
import MinimizeIcon from '@mui/icons-material/KeyboardArrowUp';
import InlineEditor from './InlineEditor';
import NoteInputActionBar from '../input/actionBar/NoteInputActionBar';
import NoteLinkSearchPopover from './NoteLinkSearchPopover';
import RevisionNoteModal from '../modals/RevisionNoteModal';
import useNoteLinking from '../../hooks/useNoteLinking';

/**
 * InlineNoteInput - Inline editor for creating QuickNotes in DeckView
 *
 * @param {Object}   props
 * @param {Function} props.onSubmit                     - Callback when note is submitted: ({ title, content, tags })
 * @param {Function} props.onCancel                     - Callback when editing is cancelled
 * @param {Array}    props.availableTags                - Available tags for autocomplete
 * @param {Function} props.onCreateTag                  - Callback for creating new tag
 * @param {boolean}  props.isSubmitting                 - Whether note submission is in progress
 */
const InlineNoteInput = ({
  onSubmit,
  onCancel,
  availableTags = [],
  onCreateTag,
  isSubmitting = false,
}) => {
  const [formData, setFormData] = useState({ title: '', content: '', tags: [] });
  const [tagError, setTagError] = useState(null);
  const [isAIOpen, setIsAIOpen] = useState(false);

  const editorRef = useRef(null);
  const handleSubmitRef = useRef(null);
  const [editor, setEditor] = useState(null);

  const {
    noteLinkState,
    wikiQuery,
    wikiFilteredNotes,
    wikiSelectedIndex,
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
  } = useNoteLinking();

  const handleTitleChange = (value) => {
    setFormData(prev => ({ ...prev, title: value }));
  };

  const handleContentChange = (value) => {
    setFormData(prev => ({ ...prev, content: value }));
  };

  const handleTagsChange = (tags) => {
    setFormData(prev => ({ ...prev, tags }));
  };

  const handleCreateTag = async (tagName) => {
    if (onCreateTag) {
      try {
        setTagError(null);
        await onCreateTag(tagName);
      } catch (error) {
        let errorMessage = 'Failed to create tag';
        if (error?.data?.error) errorMessage = error.data.error;
        else if (error?.error) errorMessage = error.error;
        else if (error?.message) errorMessage = error.message;
        setTagError(errorMessage);
        throw error;
      }
    }
  };

  const handleClearTagError = () => setTagError(null);

  const canSubmit = () => !!formData.content?.trim();

  const handleSubmit = async () => {
    if (canSubmit() && onSubmit) {
      editorRef.current?.commands.blur();
      await onSubmit({ ...formData, content: formData.content.trim() });
      setFormData({ title: '', content: '', tags: [] });
      editorRef.current?.commands.clearContent(true);
    }
  };
  handleSubmitRef.current = handleSubmit;

  const handleEditorReady = (editorInstance) => {
    editorRef.current = editorInstance;
    setEditor(editorInstance);
    requestAnimationFrame(() => {
      if (!editorInstance.isDestroyed) {
        editorInstance.commands.focus('end');
        const { to } = editorInstance.state.selection;
        editorInstance.commands.setTextSelection({ anchor: to, head: to });
      }
    });
  };

  // Keyboard shortcut: Ctrl/Cmd + S or Enter to submit.
  // Guards: skip when AI popover is open or when the create-note modal is open
  // (RevisionNoteEditor inside CreateNoteModal has its own Ctrl+S handler).
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (isAIOpen) return;
      if (createNoteQuery != null) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
        e.preventDefault();
        handleSubmitRef.current?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAIOpen, createNoteQuery]);

  return (
    <Paper
      elevation={0}
      sx={{
        border: '1px solid #e3f2fd',
        margin: 1,
        borderRadius: 2,
        backgroundColor: '#f8f9fa',
        overflow: 'hidden',
        position: 'relative',
        transition: 'all 0.2s ease-in-out',
        '&:hover': { borderColor: 'primary.main' },
        '&:focus-within': { borderColor: 'primary.light', borderWidth: '1px' }
      }}
    >
      {/* Minimize Button */}
      {onCancel && (
        <Box sx={{ position: 'absolute', top: 8, right: 8, zIndex: 1 }}>
          <Tooltip title="Minimize" placement="top">
            <IconButton
              size="small"
              onClick={onCancel}
              sx={{ bgcolor: '#f8f9fa', '&:hover': { bgcolor: 'action.hover' } }}
            >
              <MinimizeIcon fontSize="medium" />
            </IconButton>
          </Tooltip>
        </Box>
      )}

      {/* Title */}
      <TextField
        fullWidth
        multiline
        maxRows={2}
        value={formData.title}
        onChange={(e) => handleTitleChange(e.target.value)}
        inputProps={{ maxLength: 500 }}
        placeholder="Add a title..."
        variant="standard"
        sx={{
          '& .MuiInputBase-root': { paddingX: 4, paddingTop: 4, paddingBottom: 0 },
          '& .MuiInputBase-input': { fontSize: '1.25rem', lineHeight: 1.5, fontWeight: 600 },
          '& .MuiInputBase-input::placeholder': { fontSize: '1.25rem', lineHeight: 1.5, color: '#adb5bd', opacity: 1, fontWeight: 400 },
          '& .MuiInput-underline:before': { borderBottom: 'none' },
          '& .MuiInput-underline:after': { borderBottom: 'none' },
          '& .MuiInput-underline:hover:not(.Mui-disabled):before': { borderBottom: 'none' }
        }}
      />

      {/* Rich-text content editor — AI popover is managed inside InlineEditor */}
      <InlineEditor
        initialContent={formData.content}
        onChange={handleContentChange}
        placeholder="Add a note, '/' for co-writer..."
        onEditorReady={handleEditorReady}
        getContext={formData.title ? () => `Title: ${formData.title}` : undefined}
        onAIOpenChange={setIsAIOpen}
        onNoteLinkStart={handleNoteLinkStart}
        onNoteLinkUpdate={handleNoteLinkUpdate}
        onNoteLinkExit={handleNoteLinkExit}
        onNoteLinkKeyDown={handleNoteLinkKeyDown}
        onNoteLinkClick={handleNoteLinkClick}
      />

      <Box sx={{ px: 1, pb: 1 }}>
        <NoteInputActionBar
          mode="quicknote"
          editor={editor}
          selectedTags={formData.tags}
          onTagsChange={handleTagsChange}
          availableTags={availableTags}
          onCreateTag={handleCreateTag}
          tagError={tagError}
          onClearTagError={handleClearTagError}
          onSubmit={handleSubmit}
          isSubmitDisabled={!canSubmit() || isAIOpen}
          isSubmitting={isSubmitting}
          submitTooltip="Save note (Ctrl + Enter / CMD + Enter)"
          onLinkNote={() => {
            if (!editor) return;
            const { from, to, empty } = editor.state.selection;
            const selectedText = empty ? '' : editor.state.doc.textBetween(from, to);
            editor.commands.insertWikiLink(selectedText);
          }}
        />
      </Box>

      <NoteLinkSearchPopover
        open={!!noteLinkState}
        anchorEl={noteLinkState?.anchorEl}
        filteredNotes={wikiFilteredNotes}
        selectedIndex={wikiSelectedIndex}
        onHover={setWikiSelectedIndex}
        onSelect={handleNoteLinkSelect}
        onClose={handleNoteLinkExit}
        wikiQuery={wikiQuery}
        onCreateNote={handleNoteLinkCreateRequest}
      />

      {createNoteQuery != null && (
        <RevisionNoteModal
          title="Create New Note"
          open={true}
          onClose={handleNoteLinkCreateCancel}
          onSubmit={(data, keepOpen) => handleCreateLinkedNoteSubmit(data, editorRef.current, keepOpen)}
          initialTitle={createNoteQuery}
          availableTags={availableTags}
          onCreateTag={onCreateTag ? ({ name }) => onCreateTag(name) : undefined}
        />
      )}
    </Paper>
  );
};

export default InlineNoteInput;

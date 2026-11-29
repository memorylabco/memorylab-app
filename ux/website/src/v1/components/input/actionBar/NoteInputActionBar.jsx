import React, { useState, useRef } from 'react';
import {
  IconButton,
  Popover,
  Box,
  Tooltip
} from '@mui/material';
import AutofillIcon from '@mui/icons-material/ContentCopyOutlined';
import PreviewIcon from '@mui/icons-material/Visibility';
import SwapVertIcon from '@mui/icons-material/SyncOutlined';
import TextFormatIcon from '@mui/icons-material/TextFormat';
import FormatBoldIcon from '@mui/icons-material/FormatBold';
import FormatItalicIcon from '@mui/icons-material/FormatItalic';
import FormatUnderlinedIcon from '@mui/icons-material/FormatUnderlined';
import FormatListBulletedIcon from '@mui/icons-material/FormatListBulleted';
import FormatListNumberedIcon from '@mui/icons-material/FormatListNumbered';
import DataArrayOutlinedIcon from '@mui/icons-material/DataArrayOutlined';
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined';
import ActionBarView from './ActionBarView';
import TagInput from '../../tags/TagInput';
import StyledTooltip from '../../ui/StyledTooltip';

/**
 * NoteInputActionBar - Unified action bar for all note input types
 * Supports QuickNote, Flashcard, and Cloze inputs with conditional rendering
 *
 * @param {Object} props
 * @param {String} props.mode - Input mode: 'quicknote', 'flashcard', 'cloze'
 *
 * // QuickNote-specific
 * @param {Boolean} props.showTitleButton - Whether to show title toggle button
 * @param {Boolean} props.showTitleInput - Whether title input is currently shown
 * @param {Function} props.onToggleTitle - Callback for title toggle
 *
 * // Flashcard/Cloze-specific
 * @param {Boolean} props.showAutofill - Whether to show autofill button
 * @param {Function} props.onAutofill - Callback for autofill click
 *
 * // Flashcard-specific
 * @param {Function} props.onPreview - Callback for preview click
 * @param {Function} props.onSwap - Callback for swapping front/back
 *
 * // Common
 * @param {Array} props.selectedTags - Currently selected tags
 * @param {Function} props.onTagsChange - Callback for tag changes
 * @param {Array} props.availableTags - Available tags for autocomplete
 * @param {Function} props.onCreateTag - Callback for creating new tag
 * @param {String} props.tagError - Tag error message
 * @param {Function} props.onClearTagError - Callback to clear tag error
 * @param {Function} props.onSubmit - Submit handler
 * @param {Boolean} props.isSubmitDisabled - Whether submit is disabled
 * @param {Boolean} props.isSubmitting - Whether submission is in progress
 * @param {String} props.submitTooltip - Tooltip for submit button
 * @param {Element} props.characterCounter - Character counter element (QuickNote/Cloze)
 */
const FORMAT_ACTIONS = [
  { tooltip: 'Bold', icon: <FormatBoldIcon sx={{ fontSize: '1.2rem' }} />, command: (editor) => editor.chain().focus().toggleBold().run() },
  { tooltip: 'Italic', icon: <FormatItalicIcon sx={{ fontSize: '1.2rem' }} />, command: (editor) => editor.chain().focus().toggleItalic().run() },
  { tooltip: 'Underline', icon: <FormatUnderlinedIcon sx={{ fontSize: '1.2rem' }} />, command: (editor) => editor.chain().focus().toggleUnderline().run() },
  { tooltip: 'Bullet list', icon: <FormatListBulletedIcon sx={{ fontSize: '1.2rem' }} />, command: (editor) => editor.chain().focus().toggleBulletList().run() },
  { tooltip: 'Numbered list', icon: <FormatListNumberedIcon sx={{ fontSize: '1.2rem' }} />, command: (editor) => editor.chain().focus().toggleOrderedList().run() },
];

const NoteInputActionBar = ({
  mode,
  // Flashcard/Cloze props
  showAutofill = false,
  onAutofill,
  // Flashcard props
  onPreview,
  onSwap,
  // Flashcard hint toggle
  showHint = false,
  onToggleHint,
  // Common props
  selectedTags = [],
  onTagsChange,
  availableTags = [],
  onCreateTag,
  tagError,
  onClearTagError,
  onSubmit,
  isSubmitDisabled = true,
  isSubmitting = false,
  submitTooltip = 'Save note (Ctrl + Enter / CMD + Enter)',
  characterCounter = null,
  editor = null,
  onLinkNote = null,
}) => {
  const [paletteAnchor, setPaletteAnchor] = useState(null);
  const closeTimeoutRef = useRef(null);

  const openPalette = (e) => {
    clearTimeout(closeTimeoutRef.current);
    setPaletteAnchor(e.currentTarget);
  };

  const schedulePaletteClose = () => {
    closeTimeoutRef.current = setTimeout(() => setPaletteAnchor(null), 100);
  };
  const leftActions = [];

  // Format palette (quicknote only, when a tiptap editor is available)
  if (mode === 'quicknote' && editor) {
    leftActions.push({
      type: 'button',
      show: true,
      element: (
        <IconButton
          size="small"
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={openPalette}
          onMouseLeave={schedulePaletteClose}
          onClick={openPalette}
          sx={{
            opacity: 0.6,
            color: 'rgba(0, 0, 0, 0.6)',
            backgroundColor: 'transparent',
            '&:hover': {
              opacity: 1,
              backgroundColor: 'rgba(0, 0, 0, 0.04)',
            },
          }}
        >
          <TextFormatIcon sx={{ fontSize: '1.4rem' }} />
        </IconButton>
      )
    });
  }

  // QuickNote: Link note button
  if (mode === 'quicknote' && editor && onLinkNote) {
    leftActions.push({
      type: 'button',
      show: true,
      element: (
        <StyledTooltip title="Link to another note" placement="top">
          <IconButton
            size="small"
            onMouseDown={(e) => {
              e.preventDefault(); // prevent editor focus loss
              onLinkNote();
            }}
            sx={{
              opacity: 0.6,
              color: 'rgba(0, 0, 0, 0.6)',
              backgroundColor: 'transparent',
              '&:hover': {
                opacity: 1,
                backgroundColor: 'rgba(0, 0, 0, 0.04)',
              },
            }}
          >
            <DataArrayOutlinedIcon sx={{ fontSize: '1.4rem' }} />
          </IconButton>
        </StyledTooltip>
      ),
    });
  }

  // Flashcard/Cloze: Autofill button
  if ((mode === 'flashcard' || mode === 'cloze') && showAutofill && onAutofill) {
    leftActions.push({
      type: 'button',
      show: true,
      tooltip: 'Autofill from note title and content',
      element: (
        <IconButton
          size="small"
          onClick={onAutofill}
          sx={{
            opacity: 0.6,
            color: 'rgba(0, 0, 0, 0.6)',
            backgroundColor: 'transparent',
            '&:hover': {
              opacity: 1,
              backgroundColor: 'rgba(0, 0, 0, 0.04)',
            },
          }}
        >
          <AutofillIcon sx={{ fontSize: '1.4rem' }} />
        </IconButton>
      )
    });
  }

  // Flashcard: Swap button
  if (mode === 'flashcard' && onSwap) {
    leftActions.push({
      type: 'button',
      show: true,
      tooltip: 'Swap front and back',
      element: (
        <IconButton
          size="small"
          onClick={onSwap}
          sx={{
            opacity: 0.6,
            color: 'rgba(0, 0, 0, 0.6)',
            backgroundColor: 'transparent',
            '&:hover': {
              opacity: 1,
              backgroundColor: 'rgba(0, 0, 0, 0.04)',
            },
          }}
        >
          <SwapVertIcon sx={{ fontSize: '1.4rem' }} />
        </IconButton>
      )
    });
  }

  // Flashcard: Hint toggle button
  if (mode === 'flashcard' && onToggleHint) {
    leftActions.push({
      type: 'button',
      show: true,
      element: (
        <Tooltip title={showHint ? 'Hide hint' : 'Add hint'} placement="top">
          <IconButton
            size="small"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onToggleHint}
            sx={{
              opacity: showHint ? 1 : 0.6,
              color: showHint ? 'primary.main' : 'rgba(0, 0, 0, 0.6)',
              backgroundColor: 'transparent',
              '&:hover': {
                opacity: 1,
                backgroundColor: 'rgba(0, 0, 0, 0.04)',
              },
            }}
          >
            <LightbulbOutlinedIcon sx={{ fontSize: '1.4rem' }} />
          </IconButton>
        </Tooltip>
      ),
    });
  }

  // Flashcard: Preview button
  if (mode === 'flashcard' && onPreview) {
    leftActions.push({
      type: 'button',
      show: true,
      tooltip: 'Preview flashcard',
      element: (
        <IconButton
          size="small"
          onClick={onPreview}
          sx={{
            opacity: 0.6,
            color: 'rgba(0, 0, 0, 0.6)',
            backgroundColor: 'transparent',
            '&:hover': {
              opacity: 1,
              backgroundColor: 'rgba(0, 0, 0, 0.04)',
            },
          }}
        >
          <PreviewIcon sx={{ fontSize: '1.4rem' }} />
        </IconButton>
      )
    });
  }

  // Common: Tag Input
  leftActions.push({
    type: 'component',
    show: true,
    element: (
      <TagInput
        selectedTags={selectedTags}
        onTagsChange={onTagsChange}
        availableTags={availableTags}
        onCreateTag={onCreateTag}
        placeholder="Add tags..."
        error={tagError}
        onClearError={onClearTagError}
      />
    )
  });

  return (
    <>
      <ActionBarView
        leftActions={leftActions}
        onSubmit={onSubmit}
        isSubmitDisabled={isSubmitDisabled}
        isSubmitting={isSubmitting}
        submitTooltip={submitTooltip}
        characterCounter={characterCounter}
      />

      <Popover
        open={Boolean(paletteAnchor)}
        anchorEl={paletteAnchor}
        onClose={() => setPaletteAnchor(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        onMouseDown={(e) => e.preventDefault()}
        sx={{ pointerEvents: 'none' }}
        PaperProps={{
          sx: { pointerEvents: 'auto' },
          onMouseEnter: () => clearTimeout(closeTimeoutRef.current),
          onMouseLeave: schedulePaletteClose,
        }}
        disableRestoreFocus
      >
        <Box sx={{ display: 'flex', p: 0.5 }}>
          {FORMAT_ACTIONS.map(({ tooltip, icon, command }) => (
            <Tooltip key={tooltip} title={tooltip}>
              <IconButton
                size="small"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => command(editor)}
              >
                {icon}
              </IconButton>
            </Tooltip>
          ))}
        </Box>
      </Popover>
    </>
  );
};

export default NoteInputActionBar;

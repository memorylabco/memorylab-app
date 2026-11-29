import React, { useRef } from 'react';
import { TextField, Box } from '@mui/material';
import InlineEditor from '../../deck/InlineEditor';

const MAX_NOTE_LENGTH = 5000;
const MAX_TITLE_LENGTH = 500;
const COUNTER_DISPLAY_THRESHOLD = 0.90;

const shouldShowCounter = (currentLength, maxLength) => {
  return currentLength >= (maxLength * COUNTER_DISPLAY_THRESHOLD);
};

const getCounterColor = (currentLength, maxLength) => {
  const percentage = currentLength / maxLength;
  if (percentage >= 0.95) return 'error.main';
  if (percentage >= 0.90) return 'warning.main';
  return 'text.secondary';
};

const QuickNoteInput = ({
  title = '',
  content = '',
  onTitleChange,
  onContentChange,
  onEditorReady,
  onNoteLinkStart,
  onNoteLinkUpdate,
  onNoteLinkExit,
  onNoteLinkKeyDown,
  onNoteLinkClick,
}) => {
  const editorRef = useRef(null);

  const handleEditorReady = (editor) => {
    editorRef.current = editor;
    if (onEditorReady) onEditorReady(editor);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, padding: 2 }}>
      {/* Title Input */}
      <TextField
          fullWidth
          multiline
          maxRows={2}
          value={title}
          onChange={(e) => { if (onTitleChange) onTitleChange(e.target.value); }}
          inputProps={{ maxLength: MAX_TITLE_LENGTH }}
          placeholder="Add a title..."
          variant="standard"
          sx={{
            '& .MuiInputBase-root': { paddingX: 2, paddingTop: 2, paddingBottom: 0 },
            '& .MuiInputBase-input': { fontSize: '1.25rem', lineHeight: 1.5, fontWeight: 600 },
            '& .MuiInputBase-input::placeholder': { fontSize: '1.25rem', lineHeight: 1.5, opacity: 0.6, fontWeight: 400 },
            '& .MuiInput-underline:before': { borderBottom: 'none' },
            '& .MuiInput-underline:after': { borderBottom: 'none' },
            '& .MuiInput-underline:hover:not(.Mui-disabled):before': { borderBottom: 'none' },
          }}
        />

      {/* Content — Tiptap rich-text editor with built-in AI co-writer */}
      <InlineEditor
        initialContent={content}
        onChange={onContentChange}
        placeholder="Start writing, '/' for co-writer..."
        onEditorReady={handleEditorReady}
        getContext={title ? () => `Title: ${title}` : undefined}
        onNoteLinkStart={onNoteLinkStart}
        onNoteLinkUpdate={onNoteLinkUpdate}
        onNoteLinkExit={onNoteLinkExit}
        onNoteLinkKeyDown={onNoteLinkKeyDown}
        onNoteLinkClick={onNoteLinkClick}
        px={2}
      />
    </Box>
  );
};

export { MAX_NOTE_LENGTH, shouldShowCounter, getCounterColor };
export default QuickNoteInput;

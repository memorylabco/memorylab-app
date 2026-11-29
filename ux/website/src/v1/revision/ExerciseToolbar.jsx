import React from 'react';
import { Box, Button, Select, MenuItem } from '@mui/material';

/**
 * ExerciseToolbar Component
 *
 * A toolbar component with text buttons for switching between revision, flashcard, and cloze modes
 * Clicking unavailable exercises opens creation popups.
 * Below the 'sm' breakpoint, renders a dropdown instead of the three buttons since they no
 * longer fit next to the title on the same row.
 *
 * @param {Object} props
 * @param {string} props.currentExercise - Currently active exercise type ('revision' | 'flashcard' | 'cloze')
 * @param {Function} props.onExerciseChange - Callback when exercise type changes
 * @param {boolean} props.hasFlashcard - Whether current note has flashcard data
 * @param {boolean} props.hasCloze - Whether current note has cloze data
 * @param {Function} props.onCreateFlashcard - Callback when create/edit flashcard is clicked
 * @param {Function} props.onCreateCloze - Callback when create/edit cloze is clicked
 */
const ExerciseToolbar = ({
  currentExercise = 'revision',
  onExerciseChange,
  hasFlashcard = false,
  hasCloze = false,
  onCreateFlashcard,
  onCreateCloze
}) => {

  const handleRevisionClick = () => {
    onExerciseChange('revision');
  };

  const handleFlashcardClick = () => {
    if (hasFlashcard) {
      onExerciseChange('flashcard');
    } else {
      // If no flashcard, open creation popup
      if (onCreateFlashcard) {
        onCreateFlashcard();
      }
    }
  };

  const handleClozeClick = () => {
    if (hasCloze) {
      onExerciseChange('cloze');
    } else {
      // If no cloze, open creation popup
      if (onCreateCloze) {
        onCreateCloze();
      }
    }
  };

  const handleSelectChange = (event) => {
    const value = event.target.value;
    if (value === 'revision') handleRevisionClick();
    else if (value === 'flashcard') handleFlashcardClick();
    else if (value === 'cloze') handleClozeClick();
  };

  const getTextButtonStyles = (exerciseType, isAvailable = true) => {
    const isSelected = currentExercise === exerciseType;

    return {
      textTransform: 'none',
      fontWeight: isSelected ? 600 : 400,
      fontSize: '0.875rem',
      padding: '4px 12px',
      minWidth: 'auto',
      color: !isAvailable ? 'rgba(0, 0, 0, 0.38)' : (isSelected ? 'primary.main' : 'rgba(0, 0, 0, 0.87)'),
      backgroundColor: isSelected ? 'rgba(251, 167, 59, 0.1)' : 'transparent',
      cursor: 'pointer',
      '&:hover': {
        backgroundColor: isSelected ? 'rgba(251, 167, 59, 0.2)' : 'rgba(0, 0, 0, 0.04)',
      }
    };
  };

  return (
    <>
      {/* Button row — hidden below the 'sm' breakpoint */}
      <Box sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 1, flexShrink: 0 }}>
        <Button
          onClick={handleRevisionClick}
          sx={getTextButtonStyles('revision', true)}
        >
          Revision
        </Button>

        <Button
          onClick={handleFlashcardClick}
          sx={getTextButtonStyles('flashcard', hasFlashcard)}
        >
          Flashcard
        </Button>

        <Button
          onClick={handleClozeClick}
          sx={getTextButtonStyles('cloze', hasCloze)}
        >
          Cloze
        </Button>
      </Box>

      {/* Dropdown — shown only below the 'sm' breakpoint, when the buttons no longer fit */}
      <Select
        value={currentExercise}
        onChange={handleSelectChange}
        size="small"
        sx={{
          display: { xs: 'flex', sm: 'none' },
          flexShrink: 0,
          fontSize: '0.875rem',
          minWidth: 110,
        }}
      >
        <MenuItem value="revision">Revision</MenuItem>
        <MenuItem value="flashcard" sx={{ color: !hasFlashcard ? 'text.disabled' : undefined }}>
          Flashcard
        </MenuItem>
        <MenuItem value="cloze" sx={{ color: !hasCloze ? 'text.disabled' : undefined }}>
          Cloze
        </MenuItem>
      </Select>
    </>
  );
};

export default ExerciseToolbar;

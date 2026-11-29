import React from 'react';
import { Box, Typography } from '@mui/material';
import ExerciseToolbar from './ExerciseToolbar';

/**
 * RevisionHeader Component
 *
 * Header section for the revision interface: session progress count, the
 * current exercise's title, and the exercise toolbar.
 *
 * @param {Object} props
 * @param {number} props.completedNotes - Number of completed notes
 * @param {number} props.totalNotes - Total number of notes in session
 * @param {string} props.title - Title of the current exercise (e.g. "Review This Note", "Question")
 * @param {string} props.currentExercise - Currently active exercise type
 * @param {Function} props.onExerciseChange - Callback when exercise type changes
 * @param {boolean} props.hasFlashcard - Whether current note has flashcard data
 * @param {boolean} props.hasCloze - Whether current note has cloze data
 * @param {Function} props.onEditNote - Callback when edit note is clicked
 * @param {Function} props.onCreateFlashcard - Callback when create flashcard is clicked
 * @param {Function} props.onCreateCloze - Callback when create cloze is clicked
 */
const RevisionHeader = ({
  completedNotes,
  totalNotes,
  title,
  currentExercise,
  onExerciseChange,
  hasFlashcard,
  hasCloze,
  onEditNote,
  onCreateFlashcard,
  onCreateCloze
}) => {

  return (
    <Box sx={{
      padding: '10px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 2,
      maxWidth: 600,
      margin: '0 auto',
    }}>
      <Box sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        minWidth: 0,
      }}>
        <Typography variant="body2" color="textSecondary" sx={{ flexShrink: 0 }}>
          {completedNotes + 1} / {totalNotes}
        </Typography>
        {title && (
          <Typography variant="body1" noWrap sx={{ fontWeight: 600 }}>
            {title}
          </Typography>
        )}
      </Box>

      {/* Exercise Toolbar (dropdown on small screens) */}
      <ExerciseToolbar
        currentExercise={currentExercise}
        onExerciseChange={onExerciseChange}
        hasFlashcard={hasFlashcard}
        hasCloze={hasCloze}
        onEditNote={onEditNote}
        onCreateFlashcard={onCreateFlashcard}
        onCreateCloze={onCreateCloze}
      />
    </Box>
  );
};

export default RevisionHeader;

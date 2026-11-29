import React from 'react';
import { Box, Button } from '@mui/material';
import ThumbUp from '@mui/icons-material/ThumbUp';
import ThumbDown from '@mui/icons-material/ThumbDown';

/**
 * FeedbackSection Component
 *
 * A reusable component for displaying Easy/Hard feedback buttons
 * Shared between RevisionCard and FlashCard components
 *
 * @param {Object} props
 * @param {Function} props.onFeedback - Callback function when feedback is submitted
 * @param {boolean} props.isSubmitting - Whether feedback is being submitted
 * @param {string} props.easyLabel - Preview of the next review interval if 'Easy' is chosen (e.g. "4d")
 * @param {string} props.hardLabel - Preview of the next review interval if 'Hard' is chosen (e.g. "1d")
 */
const FeedbackSection = ({
  onFeedback,
  isSubmitting = false,
  easyLabel = '',
  hardLabel = ''
}) => {

  return (
    <Box sx={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      padding: 2,
    }}>
      <Button
        variant="outlined"
        color="error"
        size="large"
        startIcon={<ThumbDown />}
        onClick={() => onFeedback('hard')}
        disabled={isSubmitting}
        sx={{
          minWidth: 140,
          paddingTop: '14px',
          paddingBottom: '14px',
          borderRadius: 3,
          textTransform: 'none',
          fontWeight: 600,
          whiteSpace: 'nowrap',
          backgroundColor: 'white',
        }}
      >
        {hardLabel ? `Hard · ${hardLabel}` : 'Hard'}
      </Button>
      <Button
        variant="outlined"
        color="success"
        size="large"
        startIcon={<ThumbUp />}
        onClick={() => onFeedback('easy')}
        disabled={isSubmitting}
        sx={{
          minWidth: 140,
          paddingTop: '14px',
          paddingBottom: '14px',
          borderRadius: 3,
          textTransform: 'none',
          fontWeight: 600,
          whiteSpace: 'nowrap',
          backgroundColor: 'white',
        }}
      >
        {easyLabel ? `Easy · ${easyLabel}` : 'Easy'}
      </Button>
    </Box>
  );
};

export default FeedbackSection;

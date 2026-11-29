import React from 'react';
import { Box, Fade } from '@mui/material';
import FeedbackSection from './FeedbackSection';

/**
 * FeedbackPanel Component
 *
 * Renders the Easy/Hard feedback buttons below a card.
 *
 * @param {Object} props
 * @param {Function} props.onFeedback - Callback function when feedback is submitted
 * @param {boolean} props.isSubmitting - Whether feedback is being submitted
 * @param {string} props.easyLabel - Preview of the next review interval if 'Easy' is chosen (e.g. "4d")
 * @param {string} props.hardLabel - Preview of the next review interval if 'Hard' is chosen (e.g. "1d")
 * @param {boolean} props.visible - Whether the panel should be visible
 */
const FeedbackPanel = ({
  onFeedback,
  isSubmitting = false,
  easyLabel = '',
  hardLabel = '',
  visible = true
}) => {

  if (!visible) return null;
  return (
    <Fade in={visible} timeout={300}>
      <Box sx={{ maxWidth: 600, margin: '10px auto 0 auto' }}>
        <FeedbackSection
          onFeedback={onFeedback}
          isSubmitting={isSubmitting}
          easyLabel={easyLabel}
          hardLabel={hardLabel}
        />
      </Box>
    </Fade>
  );
};

export default FeedbackPanel;
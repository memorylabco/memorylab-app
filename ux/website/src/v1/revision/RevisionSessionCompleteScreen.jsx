import React from 'react';
import { Box, Typography, Button, Paper } from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';

/**
 * RevisionSessionCompleteScreen Component
 *
 * Displays when user completes a revision session
 *
 * @param {Object} props
 * @param {number} props.completedNotes - Number of notes completed in session
 * @param {function} [props.onStartOver] - Callback when "Review More" button is clicked.
 *   Omit to hide the button entirely (e.g. a fixed practice set with no "more" to fetch).
 * @param {Object} props.containerSx - Container styling overrides
 */
const RevisionSessionCompleteScreen = ({
  completedNotes = 0,
  onStartOver,
  containerSx = {}
}) => {

  return (
    <Box sx={{
      flex: 1,
      padding: 3,
      width: '100%',
      ...containerSx
    }}>
      <Box sx={{
        textAlign: 'center',
        padding: 4,
        maxWidth: 600,
        margin: '0 auto',
      }}>
        <Paper sx={{
          padding: 4,
          borderRadius: 2,
          boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
        }}>
          <Typography variant="title3" gutterBottom>
            🎉 Session Complete!
          </Typography>
          <Typography variant="body1" color="textSecondary" sx={{ mb: 2 }}>
            Great job! You've reviewed {completedNotes} notes.
          </Typography>
          {onStartOver && (
            <Box display="flex" gap={2} justifyContent="center" mt={3}>
              <Button
                variant="contained"
                startIcon={<RefreshIcon />}
                onClick={onStartOver}
                size="large"
              >
                Review More
              </Button>
            </Box>
          )}
        </Paper>
      </Box>
    </Box>
  );
};

export default RevisionSessionCompleteScreen;
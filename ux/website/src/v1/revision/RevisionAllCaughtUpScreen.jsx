import React from 'react';
import { Box, Typography, Paper } from '@mui/material';

/**
 * RevisionAllCaughtUpScreen Component
 *
 * Displays when user has no notes ready for review
 *
 * @param {Object} props
 * @param {Object} props.containerSx - Container styling overrides
 */
const RevisionAllCaughtUpScreen = ({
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
            🎉 All Caught Up!
          </Typography>
          <Typography variant="body1" color="textSecondary">
            You don't have any notes ready for review right now.
            Keep adding new notes or check back later!
          </Typography>
        </Paper>
      </Box>
    </Box>
  );
};

export default RevisionAllCaughtUpScreen;
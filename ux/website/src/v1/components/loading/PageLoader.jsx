import React from 'react';
import { LinearProgress } from '@mui/material';

/**
 * Shared Page Loader Component
 * 
 * Provides consistent loading UI across the entire application.
 * Uses Material-UI LinearProgress for a clean, modern loading experience.
 * 
 * @param {Object} props
 * @param {boolean} props.loading - Whether to show the loading indicator
 * @param {string} props.position - Position type: 'fixed' (default) or 'relative'
 * @param {number} props.zIndex - Z-index for the loader (default: 1000)
 */
const PageLoader = ({
  loading = false,
  position = 'fixed',
  zIndex = 1000
}) => {

  if (!loading) {
    return null;
  }

  return (
    <LinearProgress
      sx={{
        position,
        top: 0,
        left: 0,
        right: 0,
        zIndex
      }}
    />
  );
};

export default PageLoader;
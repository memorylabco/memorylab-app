import React from 'react';
import { Fab, Zoom } from '@mui/material';
import BackToTopIcon from '@mui/icons-material/ArrowUpward';

/**
 * BackToTopButton - Floating action button that scrolls to top
 *
 * @param {Object} props
 * @param {boolean} props.show - Whether to show the button
 * @param {Function} props.onClick - Handler for button click
 * @param {Object} props.sx - Optional style overrides
 * @param {string} props.position - Position style ('absolute' or 'fixed'), defaults to 'fixed'
 */
const BackToTopButton = ({
  show = false,
  onClick,
  sx = {},
  position = 'fixed'
}) => {


  const defaultSx = position === 'absolute' ? {
    position: 'absolute',
    bottom: 16,
    left: 0,
    right: 0,
    margin: '0 auto',
    zIndex: 1000,
    backgroundColor: 'primary.main',
    color: 'white',
    boxShadow: '0px 2px 4px rgba(0, 0, 0, 0.1)',
    width: 36,
    height: 36,
    minHeight: 36,
    '&:hover': {
      backgroundColor: 'primary.dark',
      boxShadow: '0px 2px 6px rgba(0, 0, 0, 0.15)'
    }
  } : {
    position: 'fixed',
    bottom: 16,
    right: 16,
    zIndex: 1000,
    backgroundColor: 'primary.main',
    color: 'white',
    boxShadow: '0px 2px 4px rgba(0, 0, 0, 0.1)',
    '&:hover': {
      backgroundColor: 'primary.dark',
      boxShadow: '0px 2px 6px rgba(0, 0, 0, 0.15)'
    }
  };

  return (
    <Zoom in={show}>
      <Fab
        size="small"
        onClick={onClick}
        aria-label="scroll back to top"
        sx={{ ...defaultSx, ...sx }}
      >
        <BackToTopIcon fontSize="small" />
      </Fab>
    </Zoom>
  );
};

export default BackToTopButton;

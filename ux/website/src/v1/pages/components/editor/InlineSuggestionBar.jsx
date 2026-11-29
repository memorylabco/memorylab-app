import React from 'react';
import {
  Box,
  Paper,
  Button,
  CircularProgress,
  Divider,
  IconButton,
  Tooltip,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import RefreshIcon from '@mui/icons-material/Refresh';

/**
 * InlineSuggestionBar
 * Compact action toolbar shown below an inline AI suggestion.
 * Rendered as position:absolute inside BaseEditor's position:relative root,
 * so it naturally scrolls with the document content.
 *
 * @param {{ top: number, left: number }} position - Container-relative coords (left = horizontal center)
 */
const InlineSuggestionBar = ({
  position,
  onAccept,
  onReject,
  onRegenerate,
  isRegenerating = false,
}) => {
  if (!position) return null;

  return (
    <Paper
      elevation={8}
      onMouseDown={(e) => e.preventDefault()}
      sx={{
        position: 'absolute',
        top: position.top,
        left: position.left,
        zIndex: 10,
        display: 'flex',
        alignItems: 'center',
        borderRadius: 3,
        overflow: 'hidden',
        backgroundColor: 'background.paper',
        px: 1,
        py: 1,
        gap: 1,
      }}
    >
      <Button
        variant="contained"
        color="success"
        startIcon={<CheckIcon />}
        onClick={onAccept}
        disabled={isRegenerating}
        sx={{ textTransform: 'none', fontWeight: 500 }}
      >
        Apply Revision
      </Button>

      <Button
        variant="outlined"
        color="error"
        startIcon={<CloseIcon />}
        onClick={onReject}
        disabled={isRegenerating}
        sx={{ textTransform: 'none', fontWeight: 500 }}
      >
        Reject
      </Button>

      <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

      <Tooltip title="Regenerate">
        <span>
          <IconButton
            onClick={onRegenerate}
            disabled={isRegenerating}
            sx={{
              width: 40,
              height: 40,
              color: 'text.secondary',
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            {isRegenerating
              ? <CircularProgress size={20} sx={{ color: 'inherit' }} />
              : <RefreshIcon />
            }
          </IconButton>
        </span>
      </Tooltip>
    </Paper>
  );
};

export default InlineSuggestionBar;

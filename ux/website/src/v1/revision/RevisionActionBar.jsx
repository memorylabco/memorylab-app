import React from 'react';
import { Box, IconButton, Tooltip } from '@mui/material';
import EditIcon from '@mui/icons-material/EditOutlined';
import AssistantIcon from '@mui/icons-material/AssistantOutlined';
import PolylineOutlinedIcon from '@mui/icons-material/PolylineOutlined';

/**
 * RevisionActionBar Component
 *
 * A reusable action bar for revision cards that displays assistant and edit buttons.
 * Shared across RevisionCard, FlashCard, and ClozeCard.
 *
 * @param {Object} props
 * @param {Function} props.onAssistant - Callback function when assistant button is clicked
 * @param {Function} props.onGraph - Callback function when connections button is clicked
 * @param {Function} props.onEdit - Callback function when edit button is clicked
 */
const RevisionActionBar = ({
  onAssistant,
  onGraph,
  onEdit
}) => {

  return (
    <Box sx={{
      position: 'absolute',
      right: 10,
      top: '50%',
      transform: 'translateY(-40%)',
      display: 'flex',
      gap: 0.5
    }}>
      {/* Assistant Button */}
      {onAssistant && (
        <Tooltip title="Ask AI" placement="top">
          <IconButton
            onClick={onAssistant}
            sx={{
              '&:hover': {
                backgroundColor: 'rgba(0, 0, 0, 0.04)',
              },
            }}
            size="small"
          >
            <AssistantIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}

      {/* Connections Button */}
      {onGraph && (
        <Tooltip title="View connections" placement="top">
          <IconButton
            onClick={onGraph}
            sx={{
              '&:hover': {
                backgroundColor: 'rgba(0, 0, 0, 0.04)',
              },
            }}
            size="small"
          >
            <PolylineOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}

      {/* Edit Button */}
      {onEdit && (
        <Tooltip title="Edit" placement="top">
          <IconButton
            onClick={onEdit}
            sx={{
              '&:hover': {
                backgroundColor: 'rgba(0, 0, 0, 0.04)',
              },
            }}
            size="small"
          >
            <EditIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
};

export default RevisionActionBar;

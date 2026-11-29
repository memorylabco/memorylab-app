import React from 'react';
import { Box, IconButton, Tooltip, CircularProgress } from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import StyledTooltip from '../../ui/StyledTooltip';

/**
 * ActionBarView - Reusable action bar for input components
 * Renders left-side action items and a default Send button on the right
 *
 * @param {Object} props
 * @param {Array} props.leftActions - Array of action items for left side
 *   Each item: { type: 'button' | 'component', element: ReactElement, tooltip?: string, show?: boolean }
 * @param {Function} props.onSubmit - Submit handler for Send button
 * @param {Boolean} props.isSubmitDisabled - Whether submit is disabled
 * @param {Boolean} props.isSubmitting - Whether submission is in progress
 * @param {String} props.submitTooltip - Tooltip text for submit button
 * @param {ReactElement} props.characterCounter - Optional character counter element
 */
const ActionBarView = ({
  leftActions = [],
  onSubmit,
  isSubmitDisabled = true,
  isSubmitting = false,
  submitTooltip = 'Save note (Ctrl + Enter)',
  characterCounter = null
}) => {

  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingX: 2,
        paddingY: 1,
        minHeight: '56px'
      }}
    >
      {/* Left Side - Action Items */}
      <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
        {leftActions.map((action, index) => {
          // Skip if show is explicitly false
          if (action.show === false) return null;

          // If it's a button type with tooltip
          if (action.type === 'button' && action.tooltip) {
            return (
              <StyledTooltip
                key={index}
                title={action.tooltip}
                placement="top"
              >
                {action.element}
              </StyledTooltip>
            );
          }

          // Otherwise render the element directly
          return <React.Fragment key={index}>{action.element}</React.Fragment>;
        })}
      </Box>

      {/* Right Side - Character Counter + Send button */}
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', position: 'relative' }}>
        {/* Character Counter */}
        {characterCounter}

        {/* Send Button */}
        <StyledTooltip
          title={submitTooltip}
          placement="top"
        >
          <span>
            <IconButton
              onClick={onSubmit}
              disabled={isSubmitDisabled || isSubmitting}
              size="medium"
              sx={{
                backgroundColor: !isSubmitDisabled && !isSubmitting ? 'primary.main' : 'grey.300',
                color: 'white',
                width: 42,
                height: 42,
                '&:hover': {
                  backgroundColor: !isSubmitDisabled && !isSubmitting ? 'primary.dark' : 'grey.400',
                  transform: !isSubmitting ? 'scale(1.05)' : 'none',
                },
                '&:disabled': {
                  backgroundColor: 'grey.300',
                  color: 'grey.500',
                },
                transition: 'all 0.2s ease-in-out',
              }}
            >
              {isSubmitting ? (
                <CircularProgress size={20} sx={{ color: 'white' }} />
              ) : (
                <SendIcon fontSize="medium" />
              )}
            </IconButton>
          </span>
        </StyledTooltip>
      </Box>
    </Box>
  );
};

export default ActionBarView;

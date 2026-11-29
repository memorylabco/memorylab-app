import React, { useState } from 'react';
import {
  Box,
  Popover,
  Typography,
  Divider
} from '@mui/material';
import AIInputRow from './AIInputRow';

/**
 * AIAssistantPopover Component
 * Prompt-only popover for AI writing assistant.
 * On successful generation, calls onApply immediately and closes — the inline
 * suggestion decoration in the editor serves as the content preview.
 * On failure, shows the error with a retry input.
 *
 * @param {Object} props
 * @param {boolean} props.open - Whether the popover is open
 * @param {HTMLElement} props.anchorEl - Anchor element for popover positioning
 * @param {Function} props.onClose - Close handler
 * @param {Function} props.onApply - Apply handler (content) => void
 * @param {Function} props.onGenerate - Generate handler (prompt) => Promise<{success, content, reason}>
 */
const AIAssistantPopover = ({
  open,
  anchorEl,
  onClose,
  onApply,
  onGenerate
}) => {
  const [prompt, setPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGenerate = async () => {
    if (!prompt.trim() || !onGenerate) return;

    setIsLoading(true);
    setError('');
    try {
      const response = await onGenerate(prompt);

      if (response.success) {
        // Apply immediately — the inline decoration is the preview
        onApply?.(response.content || '');
        handleReset();
        onClose();
      } else {
        setError(response.reason || 'Unable to process your request');
      }
    } catch (err) {
      console.error('Failed to generate content:', err);
      setError('An error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    setPrompt('');
    setError('');
  };

  const handleClose = () => {
    handleReset();
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      handleGenerate();
    }
  };

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={handleClose}
      disableRestoreFocus
      anchorOrigin={{
        vertical: 'bottom',
        horizontal: 'left',
      }}
      transformOrigin={{
        vertical: 'top',
        horizontal: 'left',
      }}
      slotProps={{
        paper: {
          sx: {
            width: 'auto',
            minWidth: '360px',
            maxWidth: '1000px',
            px: 1,
            borderRadius: 4,
            boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
            border: '1px solid',
            borderColor: 'divider'
          }
        }
      }}
    >
      <Box>
        <AIInputRow
          prompt={prompt}
          isLoading={isLoading}
          onPromptChange={(e) => setPrompt(e.target.value)}
          onKeyDown={handleKeyDown}
          onGenerate={handleGenerate}
          autoFocus={true}
          placeholder="What are we writing?"
        />

        {/* Error state: show reason + allow retry */}
        {error && (
          <>
            <Divider />
            <Box sx={{ px: 2, py: 1.5, bgcolor: 'error.lighter', borderRadius: 1 }}>
              <Typography variant="body2" color="error.main">
                {error}
              </Typography>
            </Box>
            <AIInputRow
              prompt={prompt}
              isLoading={isLoading}
              onPromptChange={(e) => setPrompt(e.target.value)}
              onKeyDown={handleKeyDown}
              onGenerate={handleGenerate}
              sx={{ pt: 1 }}
            />
          </>
        )}
      </Box>
    </Popover>
  );
};

export default AIAssistantPopover;

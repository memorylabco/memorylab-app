import { Box, TextField, IconButton, CircularProgress } from '@mui/material';
import SendIcon from '@mui/icons-material/ArrowUpwardOutlined';

/**
 * AIInputRow Component
 * Reusable input row for AI assistant prompt input
 *
 * @param {Object} props
 * @param {string} props.prompt - Current prompt value
 * @param {boolean} props.isLoading - Whether AI is generating
 * @param {Function} props.onPromptChange - Prompt change handler
 * @param {Function} props.onKeyDown - Keydown handler
 * @param {Function} props.onGenerate - Generate handler
 * @param {boolean} props.autoFocus - Whether to autofocus the input
 * @param {string} props.placeholder - Placeholder text for the input
 * @param {Object} props.sx - Additional MUI sx styles
 */
const AIInputRow = ({
  prompt,
  isLoading,
  onPromptChange,
  onKeyDown,
  onGenerate,
  autoFocus = false,
  placeholder = 'Ask anything...',
  sx = {},
}) => {
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-end', py: 1, ...sx }}>
      <TextField
        fullWidth
        multiline
        minRows={1}
        maxRows={8}
        size="small"
        value={prompt}
        onChange={onPromptChange}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        disabled={isLoading}
        autoFocus={autoFocus}
        sx={{
          '& .MuiOutlinedInput-root': {
            borderRadius: 3,
            '& fieldset': {
              border: 'none'
            }
          }
        }}
      />
      <IconButton
        onClick={onGenerate}
        disabled={!prompt.trim() || isLoading}
        sx={{
          bgcolor: 'primary.main',
          color: 'primary.contrastText',
          width: 40,
          height: 40,
          flexShrink: 0,
          '&:hover': {
            bgcolor: 'primary.dark'
          },
          '&.Mui-disabled': {
            bgcolor: 'action.disabledBackground',
            color: 'action.disabled'
          }
        }}
      >
        {isLoading ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : <SendIcon />}
      </IconButton>
    </Box>
  );
};

export default AIInputRow;

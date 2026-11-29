import React from 'react';
import {
  Box,
  TextField,
  Typography,
  Button,
  Divider,
  IconButton
} from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { formatMarkdown, markdownSx } from '../../../utils/content-formatter/markdown';

// Helper functions for cloze processing
const parseClozeText = (text) => {
  const regex = /\{\{([^}]+)\}\}/g;
  const answers = [];
  let match;

  while ((match = regex.exec(text)) !== null) {
    answers.push(match[1].trim());
  }

  return {
    answers,
    displayText: text.replace(/\{\{[^}]+\}\}/g, '________'),
    blankCount: answers.length
  };
};

// Helper function to render cloze text with blocks for preview
const renderClozePreview = (text) => {
  if (!text) return text;

  const clozeRegex = /\{\{([^}]+)\}\}/g;

  // First replace cloze blanks with blocks
  const textWithBlocks = text.replace(clozeRegex, (match, answer) => {
    const wordLength = answer.trim().length;
    // Create grey background block based on word length, minimum 2, maximum 10
    const blankLength = Math.max(2, Math.min(10, wordLength));
    return `<span style="display: inline-block; background-color: #999; height: 1.2em; width: ${blankLength * 0.9}em; vertical-align: text-bottom; margin: 0 1px; border-radius: 2px;"></span>`;
  });

  // Then apply markdown formatting
  return formatMarkdown(textWithBlocks);
};

const ClozeInput = ({
  clozeTitle = '',
  clozeText = '',
  onClozeChange
}) => {
  // UI state only
  const [showPreview, setShowPreview] = React.useState(false);
  const [selectedText, setSelectedText] = React.useState('');
  const [selectionRange, setSelectionRange] = React.useState(null);
  const textAreaRef = React.useRef(null);

  // Auto-focus on cloze text input at the end
  React.useEffect(() => {
    if (textAreaRef.current) {
      const input = textAreaRef.current;
      input.focus();
      // Move cursor to the end
      const length = clozeText?.length || 0;
      input.setSelectionRange(length, length);
    }
  }, []);

  const handleTextSelection = () => {
    const textarea = textAreaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;

    if (start !== end) {
      const selected = clozeText.substring(start, end);
      setSelectedText(selected);
      setSelectionRange({ start, end });
    } else {
      setSelectedText('');
      setSelectionRange(null);
    }
  };

  const handleMakeBlank = () => {
    if (!selectionRange || !selectedText.trim()) return;

    const { start, end } = selectionRange;
    const newText = clozeText.substring(0, start) +
      `{{${selectedText}}}` +
      clozeText.substring(end);

    // Update parent
    if (onClozeChange) {
      onClozeChange('text', newText);
    }

    setSelectedText('');
    setSelectionRange(null);

    // Refocus textarea
    setTimeout(() => {
      if (textAreaRef.current) {
        textAreaRef.current.focus();
      }
    }, 10);
  };

  const handleTogglePreview = () => {
    setShowPreview(!showPreview);
  };

  const handleRemoveBlank = (answerToRemove) => {
    // Find and remove the first occurrence of {{answerToRemove}} from the text
    const regex = new RegExp(`\\{\\{${answerToRemove.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}\\}`, 'g');
    const newText = clozeText.replace(regex, answerToRemove);

    // Update parent
    if (onClozeChange) {
      onClozeChange('text', newText);
    }
  };

  const parsedCloze = parseClozeText(clozeText);
  const displayText = showPreview ? renderClozePreview(clozeText) : clozeText;

  const textFieldStyles = {
    '& .MuiInputBase-root': {
      paddingX: 2,
      paddingY: 1.5,
      alignItems: 'flex-start',
      '&::-webkit-scrollbar': {
        width: '4px',
      },
      '&::-webkit-scrollbar-track': {
        background: 'rgba(0, 0, 0, 0.05)',
        borderRadius: '3px',
      },
      '&::-webkit-scrollbar-thumb': {
        background: 'rgba(128, 128, 128, 0.4)',
        borderRadius: '3px',
        transition: 'background 0.2s ease',
      },
      '&::-webkit-scrollbar-thumb:hover': {
        background: 'rgba(128, 128, 128, 0.6)',
      },
      scrollbarWidth: 'thin',
      scrollbarColor: 'rgba(128, 128, 128, 0.4) rgba(0, 0, 0, 0.05)',
    },
    '& .MuiInputBase-inputMultiline': {
      fontSize: '1rem',
      lineHeight: 1.5,
    },
    '& .MuiInputBase-input::placeholder': {
      fontSize: '1rem',
      opacity: 0.6,
    },
    '& .MuiInput-underline:before': {
      borderBottom: 'none',
    },
    '& .MuiInput-underline:after': {
      borderBottom: 'none',
    },
    '& .MuiInput-underline:hover:not(.Mui-disabled):before': {
      borderBottom: 'none',
    },
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, padding: 2 }}>
      {/* Title Input */}
      <Box>
        <Box sx={{ px: 2, pb: 0.5 }}>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
            Title (optional)
          </Typography>
        </Box>
        <TextField
          fullWidth
          value={clozeTitle}
          onChange={(e) => {
            if (onClozeChange) {
              onClozeChange('title', e.target.value);
            }
          }}
          placeholder="Add a title..."
          variant="standard"
          sx={{
            '& .MuiInputBase-root': {
              paddingX: 2,
              paddingTop: 1,
              paddingBottom: 1,
              // Modern scrollbar styles
              '&::-webkit-scrollbar': {
                width: '4px',
              },
              '&::-webkit-scrollbar-track': {
                background: 'rgba(0, 0, 0, 0.05)',
                borderRadius: '3px',
              },
              '&::-webkit-scrollbar-thumb': {
                background: 'rgba(128, 128, 128, 0.4)',
                borderRadius: '3px',
                transition: 'background 0.2s ease',
              },
              '&::-webkit-scrollbar-thumb:hover': {
                background: 'rgba(128, 128, 128, 0.6)',
              },
              '&::-webkit-scrollbar-thumb:active': {
                background: 'rgba(128, 128, 128, 0.8)',
              },
              // Firefox scrollbar
              scrollbarWidth: 'thin',
              scrollbarColor: 'rgba(128, 128, 128, 0.4) rgba(0, 0, 0, 0.05)',
            },
            '& .MuiInputBase-input': {
              fontSize: '1.1rem',
              lineHeight: 1.5,
              fontWeight: 'bold', // Make the input text bold
            },
            '& .MuiInputBase-input::placeholder': {
              fontSize: '1.1rem',
              opacity: 0.6,
              fontWeight: 'normal', // Keep placeholder normal weight
            },
            '& .MuiInput-underline:before': {
              borderBottom: 'none',
            },
            '& .MuiInput-underline:after': {
              borderBottom: 'none',
            },
            '& .MuiInput-underline:hover:not(.Mui-disabled):before': {
              borderBottom: 'none',
            },
          }}
        />
      </Box>

      {/* Text Input Area */}
      <Box>
        <Box sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          mb: 0.5,
          px: 2
        }}>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
            Content {showPreview ? '(Preview)' : '(Select text to create blanks, or manually type {{word}} to create blanks)'}
          </Typography>

          {/* Preview Toggle */}
          {parsedCloze.blankCount > 0 && (
            <IconButton
              size="small"
              onClick={handleTogglePreview}
              sx={{ p: 0.5 }}
              title={showPreview ? "Show edit view" : "Show preview"}
            >
              {showPreview ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
            </IconButton>
          )}
        </Box>

        {showPreview ? (
          <Box
            sx={(theme) => ({
              paddingX: 2,
              paddingY: 1.5,
              minHeight: '72px',
              backgroundColor: 'rgba(0, 0, 0, 0.02)',
              borderRadius: 1,
              cursor: 'default',
              fontSize: '1rem',
              lineHeight: 1.5,
              ...markdownSx(theme),
            })}
            dangerouslySetInnerHTML={{
              __html: displayText
            }}
          />
        ) : (
          <TextField
            inputRef={textAreaRef}
            fullWidth
            multiline
            minRows={3}
            maxRows={8}
            value={clozeText}
            onChange={(e) => {
              if (onClozeChange) {
                onClozeChange('text', e.target.value);
              }
            }}
            onSelect={handleTextSelection}
            onMouseUp={handleTextSelection}
            inputProps={{
              onSelect: handleTextSelection,
              onMouseUp: handleTextSelection
            }}
            placeholder="Enter the text content for your cloze test..."
            variant="standard"
            sx={textFieldStyles}
          />
        )}
      </Box>

      {/* Selection Controls */}
      {selectedText && !showPreview && (
        <Box sx={{ px: 2, py: 1 }}>
          <Box sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            p: 1.5,
            backgroundColor: 'action.hover',
            borderRadius: 1,
            border: '1px solid',
            borderColor: 'primary.main'
          }}>
            <Typography variant="body2" color="text.primary">
              Selected: <strong>"{selectedText}"</strong>
            </Typography>
            <Button
              variant="contained"
              size="small"
              onClick={handleMakeBlank}
              sx={{ ml: 'auto' }}
            >
              Make Blank
            </Button>
          </Box>
        </Box>
      )}

      {/* Preview Summary */}
      {parsedCloze.blankCount > 0 && (
        <>
          <Divider sx={{ mx: 2, opacity: 0.3 }} />
          <Box sx={{ px: 2, py: 1 }}>
            <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500, mb: 1 }}>
              Answers (click to remove)
            </Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
              {parsedCloze.answers.map((answer, index) => (
                <Box
                  key={index}
                  onClick={() => handleRemoveBlank(answer)}
                  sx={{
                    px: 1,
                    py: 0.5,
                    backgroundColor: 'primary.light',
                    color: 'primary.contrastText',
                    borderRadius: 0.5,
                    fontSize: '0.875rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    '&:hover': {
                      backgroundColor: 'error.main',
                      transform: 'scale(1.05)',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                    }
                  }}
                >
                  {index + 1}. {answer}
                </Box>
              ))}
            </Box>
          </Box>
        </>
      )}
    </Box>
  );
};

export default ClozeInput;
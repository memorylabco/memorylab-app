import React from 'react';
import {
  Box,
  TextField,
  Typography,
  Divider
} from '@mui/material';

const getCounterColor = (currentLength, maxLength) => {
  const percentage = currentLength / maxLength;
  if (percentage >= 0.95) return 'error.main';
  if (percentage >= 0.90) return 'warning.main';
  return 'text.secondary';
};

const textFieldStyles = {
  '& .MuiInputBase-root': {
    paddingX: 2,
    paddingY: 1.5,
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

/**
 * FlashcardInput - Controlled flashcard input component
 * Renders flashcard fields and manages UI state (focus, preview)
 *
 * @param {Object} props
 * @param {Object} props.flashcard - Flashcard data object
 * @param {String} props.flashcard.front - Front content
 * @param {String} props.flashcard.back - Back content
 * @param {String} props.flashcard.hint - Hint content (optional)
 * @param {Function} props.onFlashcardChange - Callback when flashcard fields change (field, value)
 * @param {Function} props.onAutofill - Callback for autofill action
 * @param {Boolean} props.showHintInput - Whether to show hint input
 * @param {Number} props.maxLength - Maximum character length (default: 2000)
 * @param {Number} props.counterDisplayThreshold - Threshold to show counter (default: 0.90)
 * @param {Array} props.selectedTags - Currently selected tags
 * @param {Array} props.availableTags - Available tags for autocomplete
 * @param {Function} props.onCreateTag - Callback for creating new tag
 * @param {Function} props.onTagsChange - Callback when tags change
 * @param {Function} props.onSubmit - Submit handler
 * @param {String} props.submitTooltip - Tooltip for submit button
 */
const FlashcardInput = ({
  flashcard = {},
  onFlashcardChange,
  showHintInput = false,
  maxLength = 2000,
  counterDisplayThreshold = 0.90
}) => {

  // UI state only
  const [isFocused, setIsFocused] = React.useState(false);
  const [activeField, setActiveField] = React.useState('');

  // Ref for auto-focus
  const frontInputRef = React.useRef(null);

  // Auto-focus front input at the end
  React.useEffect(() => {
    if (frontInputRef.current) {
      const input = frontInputRef.current;
      input.focus();
      // Move cursor to the end
      const length = flashcard?.front?.length || 0;
      input.setSelectionRange(length, length);
    }
  }, []);

  const handleFocus = (field) => {
    setIsFocused(true);
    setActiveField(field);
  };

  const handleBlur = () => {
    setIsFocused(false);
    setActiveField('');
  };

  const shouldShowCounter = (currentLength) => {
    return currentLength >= (maxLength * counterDisplayThreshold);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, padding: 2 }}>
      {/* Front Content */}
      <Box>
        <Box sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          mb: 0.5,
          px: 2
        }}>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
            Front
          </Typography>
          {isFocused && activeField === 'front' && shouldShowCounter(flashcard.front?.length || 0) && (
            <Typography
              variant="caption"
              sx={{
                color: getCounterColor(flashcard.front?.length || 0, maxLength),
                fontWeight: (flashcard.front?.length || 0) >= (maxLength * 0.95) ? 'bold' : 'normal'
              }}
            >
              {`${flashcard.front?.length || 0}/${maxLength}`}
            </Typography>
          )}
        </Box>
        <TextField
          fullWidth
          multiline
          minRows={2}
          maxRows={3}
          value={flashcard.front || ''}
          onChange={(e) => {
            if (e.target.value.length <= maxLength && onFlashcardChange) {
              onFlashcardChange('front', e.target.value);
            }
          }}
          inputProps={{
            maxLength: maxLength
          }}
          inputRef={frontInputRef}
          onFocus={() => handleFocus('front')}
          onBlur={handleBlur}
          placeholder="What's the question or prompt?"
          variant="standard"
          sx={textFieldStyles}
        />
      </Box>

      <Divider sx={{ mx: 2, opacity: 0.3 }} />

      {/* Back Content */}
      <Box>
        <Box sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          mb: 0.5,
          px: 2
        }}>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
            Back
          </Typography>
          {isFocused && activeField === 'back' && shouldShowCounter(flashcard.back?.length || 0) && (
            <Typography
              variant="caption"
              sx={{
                color: getCounterColor(flashcard.back?.length || 0, maxLength),
                fontWeight: (flashcard.back?.length || 0) >= (maxLength * 0.95) ? 'bold' : 'normal'
              }}
            >
              {`${flashcard.back?.length || 0}/${maxLength}`}
            </Typography>
          )}
        </Box>
        <TextField
          fullWidth
          multiline
          minRows={2}
          maxRows={4}
          value={flashcard.back || ''}
          onChange={(e) => {
            if (e.target.value.length <= maxLength && onFlashcardChange) {
              onFlashcardChange('back', e.target.value);
            }
          }}
          inputProps={{
            maxLength: maxLength
          }}
          onFocus={() => handleFocus('back')}
          onBlur={handleBlur}
          placeholder="What's the answer or explanation?"
          variant="standard"
          sx={textFieldStyles}
        />
      </Box>

      {/* Hint Content (Optional) */}
      {showHintInput && (
        <>
          <Divider sx={{ mx: 2, opacity: 0.3 }} />
          <Box>
            <Box sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              mb: 0.5,
              px: 2
            }}>
              <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
                Hint (Optional)
              </Typography>
              {isFocused && activeField === 'hint' && shouldShowCounter(flashcard.hint?.length || 0) && (
                <Typography
                  variant="caption"
                  sx={{
                    color: getCounterColor(flashcard.hint?.length || 0, maxLength),
                    fontWeight: (flashcard.hint?.length || 0) >= (maxLength * 0.95) ? 'bold' : 'normal'
                  }}
                >
                  {`${flashcard.hint?.length || 0}/${maxLength}`}
                </Typography>
              )}
            </Box>
            <TextField
              fullWidth
              multiline
              maxRows={2}
              value={flashcard.hint || ''}
              onChange={(e) => {
                if (e.target.value.length <= maxLength && onFlashcardChange) {
                  onFlashcardChange('hint', e.target.value);
                }
              }}
              inputProps={{
                maxLength: maxLength
              }}
              onFocus={() => handleFocus('hint')}
              onBlur={handleBlur}
              placeholder="Optional hint to help with the answer..."
              variant="standard"
              sx={textFieldStyles}
            />
          </Box>
        </>
      )}
    </Box>
  );
};

export default FlashcardInput;

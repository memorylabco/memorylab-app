import { useState } from 'react';
import { Card, CardContent, Typography, Button, Box } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import FlipToBackSharp from '@mui/icons-material/FlipToBackSharp';
import FlipToFrontSharp from '@mui/icons-material/FlipToFrontSharp';
import { formatMarkdown, markdownSx } from '../utils/content-formatter/markdown';
import RevisionActionBar from './RevisionActionBar';

/**
 * FlashCard Component
 *
 * A reusable component for displaying flashcards with flip functionality and hints.
 * Uses Material-UI components when available for consistent styling.
 *
 * @param {Object} props
 * @param {Object} props.note - Note object with id, title, content, and flashcard data
 * @param {Function} props.onEditFlashcard - Callback function when edit button is clicked
 */
const FlashCard = ({
  note,
  isRevealed = false,
  onRevealToggle,
  onEditFlashcard,
  onAssistant,
  onGraph,
}) => {
  const [showHint, setShowHint] = useState(false);

  const handleFlip = () => {
    if (onRevealToggle) {
      onRevealToggle();
    }
  };

  const handleHintToggle = () => {
    setShowHint(!showHint);
  };

  // Get flashcard data or fallback to note content
  const flashcardData = note.flashcard || {};
  const frontContent = flashcardData.front || note.title || 'No front content';
  const backContent = flashcardData.back || note.content || 'No back content';
  const hintContent = flashcardData.hint || '';

  return (
    <Box sx={{
      maxWidth: 600,
      margin: '20px auto',
    }}>
      {/* Card Container with perspective for 3D flip */}
      <Box sx={{
        perspective: '1200px',
        minHeight: '320px',
        perspectiveOrigin: 'center center',
        position: 'relative',
        marginBottom: 2,
      }}>
        <Box sx={{
          position: 'relative',
          width: '100%',
          minHeight: '320px',
          transformStyle: 'preserve-3d',
          transform: isRevealed ? 'rotateY(180deg)' : 'rotateY(0deg)',
          willChange: 'transform',
        }}>
          {/* Front Card */}
          <Card sx={{
            position: 'absolute',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            borderRadius: 2,
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
            backgroundColor: '#FFF',
            minHeight: '320px',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
            '&:hover': {
              boxShadow: '0 12px 32px rgba(0,0,0,0.15)',
            },
          }}>
            <Box sx={{
              position: 'relative',
              minHeight: 40,
              flexShrink: 0,
            }}>
              <RevisionActionBar
                onAssistant={onAssistant}
                onGraph={onGraph}
                onEdit={onEditFlashcard}
              />
            </Box>

            <CardContent sx={{
              padding: 3,
              flex: 1,
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
            }}>
              <Typography
                sx={(theme) => ({
                  fontSize: '1.2rem',
                  color: 'text.primary',
                  marginBottom: 3,
                  lineHeight: 1.6,
                  ...markdownSx(theme),
                })}
                dangerouslySetInnerHTML={{
                  __html: formatMarkdown(frontContent)
                }}
              />

              {/* Hint Button */}
              {hintContent && (
                <Box sx={{ marginTop: 2, marginBottom: 2, display: 'flex', justifyContent: 'center' }}>
                  <Button
                    onClick={handleHintToggle}
                    variant="text"
                    size="small"
                    startIcon={<VisibilityIcon />}
                    sx={{
                      color: 'text.secondary',
                      fontSize: '0.85rem',
                      textTransform: 'none',
                    }}
                  >
                    {showHint ? 'Hide Hint' : 'Show Hint'}
                  </Button>
                </Box>
              )}

              {/* Hint Content */}
              {hintContent && (
                <Box sx={{
                  padding: showHint ? 2 : 0,
                  backgroundColor: 'grey.50',
                  borderRadius: 1,
                  border: showHint ? '1px solid rgba(0, 0, 0, 0.12)' : 'none',
                  fontSize: '0.95rem',
                  color: 'text.secondary',
                  lineHeight: 1.4,
                  transition: 'all 0.3s ease-in-out',
                  transform: showHint ? 'scaleY(1)' : 'scaleY(0)',
                  transformOrigin: 'top',
                  opacity: showHint ? 1 : 0,
                  maxHeight: showHint ? '200px' : '0px',
                  overflow: 'hidden',
                  marginBottom: showHint ? 2 : 0,
                }}>
                  {showHint && (
                    <div
                      dangerouslySetInnerHTML={{
                        __html: formatMarkdown(hintContent)
                      }}
                    />
                  )}
                </Box>
              )}
            </CardContent>

            {/* Reveal Answer footer */}
            <Box sx={{
              minHeight: 56,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'center',
              paddingTop: 1,
            }}>
              <Button
                onClick={handleFlip}
                variant="text"
                size="small"
                startIcon={<FlipToBackSharp />}
                sx={{
                  color: 'primary.main',
                  fontSize: '0.85rem',
                  textTransform: 'none',
                  fontWeight: 600,
                }}
              >
                Reveal Answer
              </Button>
            </Box>
          </Card>

          {/* Back Card */}
          <Card sx={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            borderRadius: 2,
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
            backgroundColor: '#FFF',
            minHeight: '320px',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
            transform: 'rotateY(180deg)',
            '&:hover': {
              boxShadow: '0 12px 32px rgba(0,0,0,0.15)',
            },
          }}>
            <Box sx={{
              position: 'relative',
              minHeight: 40,
              flexShrink: 0,
            }}>
              <RevisionActionBar
                onAssistant={onAssistant}
                onGraph={onGraph}
                onEdit={onEditFlashcard}
              />
            </Box>

            <CardContent sx={{
              padding: 4,
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
            }}>
              <Typography
                sx={(theme) => ({
                  color: 'text.primary',
                  marginBottom: 3,
                  lineHeight: 1.6,
                  ...markdownSx(theme),
                })}
                dangerouslySetInnerHTML={{
                  __html: formatMarkdown(backContent)
                }}
              />
            </CardContent>

            {/* Try Again footer */}
            <Box sx={{
              minHeight: 56,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'center',
              paddingTop: 1,
            }}>
              <Button
                onClick={handleFlip}
                variant="text"
                size="small"
                startIcon={<FlipToFrontSharp />}
                sx={{
                  color: 'primary.main',
                  fontSize: '0.85rem',
                  textTransform: 'none',
                  fontWeight: 600,
                }}
              >
                Try Again
              </Button>
            </Box>
          </Card>
        </Box>
      </Box>
    </Box>
  );
};

export default FlashCard;

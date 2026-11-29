import React from 'react';
import { Box, Typography, Button, Card, CardContent } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import Refresh from '@mui/icons-material/Refresh';
import { formatMarkdown, markdownSx } from '../utils/content-formatter/markdown';
import RevisionActionBar from './RevisionActionBar';

/**
 * ClozeCard Component
 *
 * Displays cloze test content for revision with reveal/hide functionality
 * Follows the same layout pattern as RevisionCard
 *
 * @param {Object} props
 * @param {Object} props.note - Note object with cloze data
 * @param {boolean} props.isRevealed - Whether answers are revealed
 * @param {Function} props.onRevealToggle - Callback to toggle answer visibility
 * @param {Function} props.onEditCloze - Callback function when edit button is clicked
 */
const ClozeCard = ({
  note,
  isRevealed = false,
  onRevealToggle,
  onEditCloze,
  onAssistant,
  onGraph,
}) => {

  if (!note || !note.cloze) {
    return null;
  }

  const { title, text } = note.cloze;

  // Process cloze content to show blanks or answers
  const renderClozeContent = (text) => {
    if (!text) return text;

    // Simple regex to find cloze blanks: {{answer}}
    const clozeRegex = /\{\{([^}]+)\}\}/g;

    if (isRevealed) {
      // Show answers highlighted in green
      return text.replace(clozeRegex, (match, answer) => {
        return `<span style="color: #2e7d32; font-weight: 600; background-color: rgba(46, 125, 50, 0.1); padding: 2px 4px; border-radius: 3px;">${answer}</span>`;
      });
    } else {
      // Show blanks with length based on word length
      return text.replace(clozeRegex, (match, answer) => {
        const wordLength = answer.trim().length;
        // Create grey background block based on word length, minimum 2, maximum 10
        const blankLength = Math.max(2, Math.min(10, wordLength));
        return `<span style="display: inline-block; background-color: #999; height: 1.2em; width: ${blankLength * 0.9}em; vertical-align: text-bottom; margin: 0 1px; border-radius: 2px;"></span>`;
      });
    }
  };

  return (
    <Box>
      <Card sx={{
        maxWidth: 600,
        minHeight: 320,
        margin: '20px auto',
        borderRadius: 2,
        boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
        transition: 'transform 0.2s ease-in-out',
        backgroundColor: 'white',
        display: 'flex',
        flexDirection: 'column',
        '&:hover': {
          transform: 'translateY(-2px)',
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
            onEdit={onEditCloze}
          />
        </Box>

        <CardContent sx={{
          padding: 4,
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
        }}>
          {title && (
            <Typography variant="h3" sx={{
              color: 'primary.main',
              marginBottom: 2,
            }}>
              {title}
            </Typography>
          )}

          <Typography sx={(theme) => ({
            color: 'text.secondary',
            marginBottom: 2,
            ...markdownSx(theme),
          })}
            dangerouslySetInnerHTML={{
              __html: formatMarkdown(renderClozeContent(text))
            }}
          />
        </CardContent>

        {/* Reveal/Try Again footer */}
        <Box sx={{
          minHeight: 56,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          paddingTop: 1,
        }}>
          <Button
            onClick={onRevealToggle}
            variant="text"
            size="small"
            startIcon={isRevealed ? <Refresh /> : <VisibilityIcon />}
            sx={{
              color: 'primary.main',
              fontSize: '0.85rem',
              textTransform: 'none',
              fontWeight: 600,
            }}
          >
            {isRevealed ? 'Try Again' : 'Reveal Answers'}
          </Button>
        </Box>
      </Card>
    </Box>
  );
};

export default ClozeCard;
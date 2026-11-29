import React from 'react';
import { Card, CardContent, Typography, Box } from '@mui/material';
import { formatMarkdown, markdownSx } from '../utils/content-formatter/markdown';
import RevisionActionBar from './RevisionActionBar';

/**
 * RevisionCard Component
 *
 * A reusable component for displaying revision cards across platforms.
 * Uses Material-UI components when available for consistent styling.
 *
 * @param {Object} props
 * @param {Object} props.note - Note object with id, title, content
 * @param {Function} props.onEditNote - Callback function when edit button is clicked
 * @param {Function} props.onAssistant - Callback function when assistant button is clicked
 * @param {Function} props.onNoteLinkClick - Called with noteId when a note link in content is clicked
 */
const RevisionCard = ({
  note,
  onEditNote,
  onAssistant,
  onGraph,
  onNoteLinkClick,
}) => {

  const handleContentClick = (e) => {
    const target = e.target.closest('.note-link');
    if (!target) return;
    onNoteLinkClick?.(target.dataset.noteId || null, target.textContent?.trim(), note.id);
  };

  return (
    <Box>
      {/* Revision Card */}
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
            onEdit={onEditNote}
          />
        </Box>

        <CardContent sx={{
          padding: 4,
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
        }}>
          <Typography variant="h3" sx={{
            color: 'primary.main',
            marginBottom: 2,
          }}>
            {note.title}
          </Typography>

          <Typography variant="body1" sx={(theme) => ({
            color: 'text.secondary',
            marginBottom: 2,
            ...markdownSx(theme),
          })}
            dangerouslySetInnerHTML={{
              __html: formatMarkdown(note.content)
            }}
            onClick={handleContentClick}
          />
        </CardContent>

        {/* Reserved footer slot — matches FlashCard/ClozeCard's action-button area so body content centers identically across all three */}
        <Box sx={{ minHeight: 56, flexShrink: 0 }} />
      </Card>

    </Box>
  );
};

export default RevisionCard;

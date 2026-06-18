import React, { useState } from 'react';
import { Box, Typography } from '@mui/material';
import RevisionCore from '@shared/revision/RevisionCore';

const due = { nextReviewDate: new Date(Date.now() - 1000).toISOString() };

const DEMO_NOTES = [
  {
    id: 'sr-1',
    title: 'Spaced Repetition',
    content: 'Review intervals increase each time you recall correctly. Reviewing just before you forget strengthens memory far more than reviewing while knowledge is still fresh.',
    reviewData: due,
    topicId: null,
    tags: [],
  },
  {
    id: 'sr-2',
    title: 'The Forgetting Curve',
    content: 'Without review, roughly 70% of new information is forgotten within 24 hours.',
    flashcard: {
      front: 'What percentage of new information is forgotten within 24 hours without review?',
      back: 'Roughly 70%. Ebbinghaus showed that memory decays rapidly without reinforcement — spaced repetition resets the curve.',
    },
    reviewData: due,
    topicId: null,
    tags: [],
  },
  {
    id: 'sr-3',
    title: 'Active Recall',
    content: 'Testing yourself on material is more effective than re-reading.',
    cloze: {
      text: 'Testing yourself on material is more effective than {{re-reading}}. Retrieving a memory {{strengthens}} the neural pathway; passive review does not.',
    },
    reviewData: due,
    topicId: null,
    tags: [],
  },
];

const BULLETS = [
  {
    label: 'Review at the right moment',
    body: 'Notes surface just before you\'re about to forget them, not too early, not too late.',
  },
  {
    label: 'Rate Easy or Hard',
    body: 'Your rating adjusts the next interval. Harder notes come back sooner; confident recalls space out further.',
  },
  {
    label: 'Build long-term memory',
    body: 'Consistent short sessions compound over time, moving knowledge from short-term recall into lasting memory.',
  },
];

const SpacedRepetitionSection = () => {
  const [sessionKey, setSessionKey] = useState(0);

  const handleSubmitReview = async (_noteId, response) => {
    const days = response === 'Easy' ? 3 : 1;
    return {
      nextReviewDate: new Date(Date.now() + days * 86_400_000).toISOString(),
      xpEarned: 5,
    };
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: { xs: 'column', md: 'row' },
        alignItems: 'stretch',
        gap: { xs: 4, md: 6 },
        mt: 6,
      }}
    >
      {/* Left: bullets */}
      <Box sx={{ flex: '1 1 40%', textAlign: 'left', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {BULLETS.map(({ label, body }) => (
            <Box
              key={label}
              component="li"
              sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, mb: 2.5 }}
            >
              <Box
                sx={{
                  mt: '5px',
                  flexShrink: 0,
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  bgcolor: 'primary.main',
                }}
              />
              <Box>
                <Typography
                  component="span"
                  variant="h3"
                  sx={{ color: '#333', display: 'block', mb: 0.5 }}
                >
                  {label}
                </Typography>
                <Typography variant="body1" sx={{ color: '#666' }}>
                  {body}
                </Typography>
              </Box>
            </Box>
          ))}
        </Box>
      </Box>

      {/* Right: revision simulation */}
      <Box sx={{ flex: '1 1 60%' }}>
        <Box
          key={sessionKey}
          sx={{
            width: '100%',
            minHeight: 480,
            borderRadius: 2,
            border: '1px solid',
            borderColor: 'divider',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <RevisionCore
            revisionNotes={DEMO_NOTES}
            tags={[]}
            topics={[]}
            decks={[]}
            isLoading={false}
            error={null}
            onSubmitReview={handleSubmitReview}
            onStartOver={async () => setSessionKey(k => k + 1)}
            containerSx={{ padding: 2 }}
          />
        </Box>
      </Box>
    </Box>
  );
};

export default SpacedRepetitionSection;

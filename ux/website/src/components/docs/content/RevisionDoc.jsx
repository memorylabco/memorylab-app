import React, { useState } from 'react';
import { Box, Typography, Divider } from '@mui/material';
import RevisionCore from '@shared/revision/RevisionCore';

export const meta = {
  href: '/docs/revise',
  section: 'Revise',
  order: 1,
  label: 'Revision',
  description: 'Learn how spaced repetition review sessions work and how to get the most out of them.',
};

const DEMO_NOTES = [
  {
    id: 'rev-1',
    title: 'Spaced Repetition',
    content: 'Review intervals increase each time you recall correctly. Reviewing just before you forget strengthens memory far more than reviewing while knowledge is still fresh.',
    reviewData: { nextReviewDate: new Date(Date.now() - 1000).toISOString() },
    topicId: null,
    tags: [],
  },
  {
    id: 'rev-2',
    title: 'Active Recall',
    content: 'Testing yourself on material is more effective than re-reading. Retrieving a memory strengthens the neural pathway; passive review does not.',
    reviewData: { nextReviewDate: new Date(Date.now() - 1000).toISOString() },
    topicId: null,
    tags: [],
  },
  {
    id: 'rev-3',
    title: 'The Forgetting Curve',
    content: 'Without review, roughly 70% of new information is forgotten within 24 hours. Spaced repetition resets the curve and moves knowledge into long-term memory.',
    reviewData: { nextReviewDate: new Date(Date.now() - 1000).toISOString() },
    topicId: null,
    tags: [],
  },
];

const RevisionSimulation = () => {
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
      key={sessionKey}
      sx={{
        width: '100%',
        height: 620,
        borderRadius: 2,
        border: '1px solid',
        borderColor: 'divider',
        overflow: 'hidden',
        mb: 4,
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
  );
};

const RevisionDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Revision
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Every note you save enters a spaced repetition schedule — memory lab surfaces it for review at
      increasing intervals, so you spend time on what you're about to forget, not what you already know.
    </Typography>

    <RevisionSimulation />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      How a session works
    </Typography>
    <Box component="ol" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1.5 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Start screen</strong> — shows how many notes are due. Optionally filter to a specific Deck,
        then click <strong>Start Revision Session</strong>.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Review card</strong> — read the note and try to recall the idea before looking at the rating
        buttons.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Rate difficulty</strong> — choose <strong>Easy</strong> or <strong>Hard</strong> based on
        how well you recalled.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Repeat</strong> — the next due note appears automatically until the session is complete.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Rating difficulty
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Your rating after each card adjusts when that note comes back:
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 2, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Easy</strong> — you recalled confidently. The interval grows; the note won't appear again
        for longer.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Hard</strong> — you struggled or forgot. The interval shrinks; the note comes back sooner
        for extra practice.
      </Typography>
    </Box>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Over time, consistently rating a note Easy moves it into long-term memory with review intervals of
      weeks or months. This compounding is what makes spaced repetition efficient.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Deck filter
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      On the start screen, select one or more Decks to limit the session to notes from those Decks.
      Useful when you want to focus on a specific subject before an exam or study block, rather than
      reviewing everything that happens to be due.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Rate honestly — the algorithm only works if you rate how well you actually recalled, not how well
        you wanted to.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Short daily sessions beat long infrequent ones — the scheduler surfaces notes at the optimal moment,
        and reviewing late resets the interval.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Notes you rate Hard repeatedly appear more often until they stick — don't skip them.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Use the AI assistant during a session to go deeper on a note you're struggling with, then rate it
        Hard so it returns soon.
      </Typography>
    </Box>
  </Box>
);

export default RevisionDoc;

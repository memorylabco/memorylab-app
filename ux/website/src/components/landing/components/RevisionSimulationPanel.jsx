import React, { useState } from 'react';
import { Box } from '@mui/material';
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

const RevisionSimulationPanel = () => {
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
  );
};

export default RevisionSimulationPanel;

import React, { useState } from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { Box } from '@mui/material';
import theme from '../../theme';
import RevisionCore from '@shared/revision/RevisionCore';
import { NotificationProvider } from '@shared/components/notification/NotificationContext.jsx';
import { SyncStatusProvider } from '@shared/contexts/SyncStatusContext.jsx';
import { EncodePanelProvider } from '@shared/contexts/EncodePanelContext.jsx';
import { NoteModalProvider } from '@shared/contexts/NoteModalContext.jsx';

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

const RevisionSimulationInner = () => {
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
        height: 540,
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

const RevisionSimulation = () => (
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <NotificationProvider>
      <SyncStatusProvider>
        <EncodePanelProvider>
          <NoteModalProvider>
            <RevisionSimulationInner />
          </NoteModalProvider>
        </EncodePanelProvider>
      </SyncStatusProvider>
    </NotificationProvider>
  </ThemeProvider>
);

export default RevisionSimulation;

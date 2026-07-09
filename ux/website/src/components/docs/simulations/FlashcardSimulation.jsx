import React, { useState } from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { Box } from '@mui/material';
import theme from '../../theme';
import FlashCard from '@shared/revision/FlashCard';

const DEMO_NOTE = {
  id: 'flashcard-demo',
  flashcard: {
    front: 'What is the **forgetting curve**?',
    back: 'A description of how memory retention drops over time without review. The sharpest drop happens in the first 24 hours.',
    hint: 'Hermann Ebbinghaus, 1885.',
  },
};

const FlashcardSimulationInner = () => {
  const [isRevealed, setIsRevealed] = useState(false);
  return (
    <Box sx={{ mb: 4 }}>
      <FlashCard note={DEMO_NOTE} isRevealed={isRevealed} onRevealToggle={() => setIsRevealed(r => !r)} />
    </Box>
  );
};

const FlashcardSimulation = () => (
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <FlashcardSimulationInner />
  </ThemeProvider>
);

export default FlashcardSimulation;

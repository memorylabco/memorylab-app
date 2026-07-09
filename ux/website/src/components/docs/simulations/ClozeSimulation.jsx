import React, { useState } from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { Box } from '@mui/material';
import theme from '../../theme';
import ClozeCard from '@shared/revision/ClozeCard';

const DEMO_NOTE = {
  id: 'cloze-demo',
  cloze: {
    title: 'The forgetting curve',
    text: 'Without review, roughly {{70%}} of new information is forgotten within {{24 hours}} of first learning it.',
  },
};

const ClozeSimulationInner = () => {
  const [isRevealed, setIsRevealed] = useState(false);
  return (
    <Box sx={{ mb: 4 }}>
      <ClozeCard note={DEMO_NOTE} isRevealed={isRevealed} onRevealToggle={() => setIsRevealed(r => !r)} />
    </Box>
  );
};

const ClozeSimulation = () => (
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <ClozeSimulationInner />
  </ThemeProvider>
);

export default ClozeSimulation;

import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { Box, Typography } from '@mui/material';
import theme from '../../theme';
import NoteGraph from '@shared/components/graph/NoteGraph';

const MOCK_NOTES = [
  { id: 'n1',  title: 'Spaced Repetition',    content: '[[n2|Active Recall]] drives retention. See [[n3|Memory Palace]] and [[n4|Forgetting Curve]].' },
  { id: 'n2',  title: 'Active Recall',         content: 'Works with [[n1|Spaced Repetition]]. Related to [[n5|Retrieval Practice]].' },
  { id: 'n3',  title: 'Memory Palace',         content: 'Uses [[n6|Method of Loci]]. Connects to [[n1|Spaced Repetition]].' },
  { id: 'n4',  title: 'Forgetting Curve',      content: 'Described by [[n7|Ebbinghaus]]. Key for [[n1|Spaced Repetition]].' },
  { id: 'n5',  title: 'Retrieval Practice',    content: 'See [[n2|Active Recall]] and [[n8|Testing Effect]].' },
  { id: 'n6',  title: 'Method of Loci',        content: 'Core technique in [[n3|Memory Palace]].' },
  { id: 'n7',  title: 'Ebbinghaus',            content: 'Studied [[n4|Forgetting Curve]]. Related to [[n1|Spaced Repetition]].' },
  { id: 'n8',  title: 'Testing Effect',        content: 'Reinforces [[n5|Retrieval Practice]]. See [[Interleaving]] for spacing strategies.' },
  { id: 'n9',  title: 'Chunking',              content: 'Complements [[n2|Active Recall]] in working memory tasks.' },
  { id: 'n10', title: 'Elaborative Encoding',  content: 'Connects to [[n3|Memory Palace]] and [[n9|Chunking]].' },
];

const GraphSimulationInner = () => (
  <>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
      Try it. Hover over a note to highlight its connections.
    </Typography>
    <Box sx={{ position: 'relative', width: '100%', height: 380, borderRadius: 2, border: '1px solid', borderColor: 'divider', overflow: 'hidden', mb: 4 }}>
      <NoteGraph notes={MOCK_NOTES} hoverColor="#fba73b" />
    </Box>
  </>
);

const GraphSimulation = () => (
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <GraphSimulationInner />
  </ThemeProvider>
);

export default GraphSimulation;

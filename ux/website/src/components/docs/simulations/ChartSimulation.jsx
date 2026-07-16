import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { Box, Chip } from '@mui/material';
import theme from '../../theme';
import Widget from '@shared/components/discover/Widget';
import NoteStatsChart from '@shared/components/discover/NoteStatsChart';

const SCENARIOS = [
  { label: 'Just starting',       new: 20, learning: 3,  relearning: 0, young: 0,  mature: 0  },
  { label: 'Building habits',     new: 8,  learning: 12, relearning: 4, young: 10, mature: 6  },
  { label: 'Established library', new: 3,  learning: 6,  relearning: 2, young: 28, mature: 61 },
];

const ChartSimulationInner = () => {
  const [idx, setIdx] = React.useState(0);
  const s = SCENARIOS[idx];
  return (
    <Box sx={{ my: 4 }}>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 2 }}>
        {SCENARIOS.map((scenario, i) => (
          <Chip
            key={scenario.label}
            label={scenario.label}
            onClick={() => setIdx(i)}
            color={i === idx ? 'primary' : 'default'}
            variant={i === idx ? 'filled' : 'outlined'}
            size="small"
          />
        ))}
      </Box>
      {/* The real product widget shell, so this demo matches the actual Discover
          card exactly. No cornerAction (the "learn about note status" info icon) -
          it links to this very docs page, so it'd be a pointless self-link here. */}
      <Widget size="large">
        <NoteStatsChart
          newCount={s.new}
          learningCount={s.learning}
          relearningCount={s.relearning}
          youngCount={s.young}
          matureCount={s.mature}
        />
      </Widget>
    </Box>
  );
};

const ChartSimulation = () => (
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <ChartSimulationInner />
  </ThemeProvider>
);

export default ChartSimulation;

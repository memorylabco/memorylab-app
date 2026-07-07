import React, { useState } from 'react';
import { ThemeProvider } from '@mui/material/styles';
import { Box, Typography, Paper, Button, Chip, Tooltip, IconButton } from '@mui/material';
import RefreshIcon from '@mui/icons-material/RefreshOutlined';
import theme from '../../theme';
import { calculateReviewData, initializeReviewData } from '@shared/utils/asrs/asrs';

const AlgorithmSimulation = () => {
  const [reviewData, setReviewData] = useState(() => initializeReviewData());
  const [history, setHistory] = useState([]);

  const handle = (response) => {
    const next = calculateReviewData(reviewData, response);
    setHistory(h => [...h, {
      rep: reviewData.repetitions + 1,
      response,
      interval: next.interval,
      easeFactor: next.easeFactor,
    }]);
    setReviewData(next);
  };

  const reset = () => {
    setReviewData(initializeReviewData());
    setHistory([]);
  };

  const intervalLabel = reviewData.interval === 1 ? '1 day' : `${reviewData.interval} days`;
  const nextReviewLabel = reviewData.interval === 1 ? 'tomorrow' : `in ${reviewData.interval} days`;

  return (
    <Paper variant="outlined" sx={{ borderRadius: 2, overflow: 'hidden', mb: 4 }}>
      <Box sx={{ display: 'flex', borderBottom: '1px solid', borderColor: 'divider' }}>
        {[
          { label: 'Interval', value: intervalLabel },
          { label: 'Ease Factor', value: reviewData.easeFactor.toFixed(2) },
          { label: 'Repetitions', value: reviewData.repetitions },
        ].map(({ label, value }, i) => (
          <Box
            key={label}
            sx={{
              flex: 1,
              py: 2,
              px: 2,
              textAlign: 'center',
              borderRight: i < 2 ? '1px solid' : 'none',
              borderColor: 'divider',
            }}
          >
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              {label}
            </Typography>
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              {value}
            </Typography>
          </Box>
        ))}
      </Box>

      <Box sx={{ px: 3, py: 1.5, borderBottom: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="body2" color="text.secondary">
          Next review: <strong>{nextReviewLabel}</strong>
        </Typography>
        <Tooltip title="Reset">
          <IconButton size="small" onClick={reset} sx={{ p: 0.5 }}>
            <RefreshIcon sx={{ fontSize: '1rem' }} />
          </IconButton>
        </Tooltip>
      </Box>

      <Box sx={{ px: 3, py: 2, display: 'flex', gap: 2, borderBottom: history.length > 0 ? '1px solid' : 'none', borderColor: 'divider' }}>
        <Button variant="outlined" color="inherit" onClick={() => handle('Hard')} sx={{ flex: 1 }}>
          Hard
        </Button>
        <Button variant="contained" color="primary" onClick={() => handle('Easy')} sx={{ flex: 1 }}>
          Easy
        </Button>
      </Box>

      {history.length > 0 && (
        <Box sx={{ px: 3, py: 1.5, maxHeight: 220, overflowY: 'auto' }}>
          {history.map((entry, i) => (
            <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.75, borderBottom: i < history.length - 1 ? '1px solid' : 'none', borderColor: 'divider' }}>
              <Typography variant="caption" color="text.disabled" sx={{ minWidth: 24 }}>
                #{entry.rep}
              </Typography>
              <Chip label={entry.response} size="small" color={entry.response === 'Easy' ? 'primary' : 'default'} sx={{ fontSize: '0.7rem', height: 20 }} />
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                → {entry.interval === 1 ? '1 day' : `${entry.interval} days`}
              </Typography>
              <Typography variant="caption" color="text.disabled">
                EF {entry.easeFactor.toFixed(2)}
              </Typography>
            </Box>
          ))}
        </Box>
      )}
    </Paper>
  );
};

const SpacedRepetitionSimulation = () => (
  <ThemeProvider theme={theme}>
    <AlgorithmSimulation />
  </ThemeProvider>
);

export default SpacedRepetitionSimulation;

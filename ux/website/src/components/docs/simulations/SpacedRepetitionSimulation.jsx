import React, { useState, useRef, useEffect } from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { Box, Typography, Paper, Button, IconButton, Tooltip, Slider, Chip } from '@mui/material';
import RefreshIcon from '@mui/icons-material/RefreshOutlined';
import ThumbUpIcon from '@mui/icons-material/ThumbUp';
import ThumbDownIcon from '@mui/icons-material/ThumbDown';
import theme from '../../theme';
import {
  calculateReviewData,
  initializeReviewData,
  MIN_HARD_INTERVAL_MULTIPLIER,
  MAX_HARD_INTERVAL_MULTIPLIER,
  DEFAULT_HARD_INTERVAL_MULTIPLIER,
} from '@shared/utils/asrs/asrs';

const SAMPLE_NOTE_CONTENT = 'Memory is stronger when learning is spread out over time rather than crammed into a single session.';

const MULTIPLIER_MARKS = [
  { value: 0.5, label: '0.5×' },
  { value: 0.6, label: '0.6×' },
  { value: 0.7, label: '0.7×' },
  { value: 0.8, label: '0.8×' },
  { value: 0.9, label: '0.9×' },
  { value: 1.0, label: '1.0×' },
];

function intervalLabel(days) {
  if (days === 1) return '1 day';
  if (days < 7) return `${days} days`;
  if (days === 7) return '1 week';
  if (days < 30) return `${Math.round(days / 7)} weeks`;
  if (days < 365) return `${Math.round(days / 30)} months`;
  return '1 year';
}

function compactInterval(days) {
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${Math.round(days / 365)}y`;
}

const AlgorithmSimulation = () => {
  const [reviewData, setReviewData] = useState(() => initializeReviewData());
  const [history, setHistory] = useState([]);
  const [multiplier, setMultiplier] = useState(DEFAULT_HARD_INTERVAL_MULTIPLIER);
  const historyRef = useRef(null);

  useEffect(() => {
    const el = historyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history]);

  const previewHard = calculateReviewData(reviewData, 'Hard', multiplier);
  const previewEasy = calculateReviewData(reviewData, 'Easy', multiplier);

  const handle = (response) => {
    const next = response === 'Hard'
      ? previewHard
      : previewEasy;
    setHistory(h => [...h, { rep: reviewData.repetitions + 1, response, interval: next.interval }]);
    setReviewData(next);
  };

  const reset = () => {
    setReviewData(initializeReviewData());
    setHistory([]);
  };

  return (
    <Paper variant="outlined" sx={{ borderRadius: 2, overflow: 'hidden', mb: 4 }}>

      {/* Note card */}
      <Box sx={{ px: 3, pt: 3, pb: 2.5 }}>
        <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.7 }}>
          {SAMPLE_NOTE_CONTENT}
        </Typography>
      </Box>

      {/* Response buttons */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, px: 3, pb: 3 }}>
        <Button
          variant="outlined"
          color="error"
          size="large"
          startIcon={<ThumbDownIcon />}
          onClick={() => handle('Hard')}
          sx={{ minWidth: 140, py: '14px', borderRadius: 3, textTransform: 'none', fontWeight: 600, bgcolor: 'white' }}
        >
          {`Hard · ${compactInterval(previewHard.interval)}`}
        </Button>
        <Button
          variant="outlined"
          color="success"
          size="large"
          startIcon={<ThumbUpIcon />}
          onClick={() => handle('Easy')}
          sx={{ minWidth: 140, py: '14px', borderRadius: 3, textTransform: 'none', fontWeight: 600, bgcolor: 'white' }}
        >
          {`Easy · ${compactInterval(previewEasy.interval)}`}
        </Button>
      </Box>

      {/* Hard interval slider */}
      <Box sx={{ px: 3, py: 2.5, borderTop: '1px solid', borderColor: 'divider', bgcolor: 'grey.50' }}>
        <Typography variant="caption" sx={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'text.secondary', display: 'block', mb: 1.5 }}>
          Hard repeat interval
        </Typography>
        <Box sx={{ px: 0.5 }}>
          <Slider
            value={multiplier}
            onChange={(_, v) => setMultiplier(v)}
            min={MIN_HARD_INTERVAL_MULTIPLIER}
            max={MAX_HARD_INTERVAL_MULTIPLIER}
            step={0.1}
            marks={MULTIPLIER_MARKS}
            valueLabelDisplay="auto"
            size="small"
          />
        </Box>
      </Box>

      {/* History */}
      {history.length > 0 && (
        <Box ref={historyRef} sx={{ borderTop: '1px solid', borderColor: 'divider', px: 3, py: 1.5, maxHeight: 180, overflowY: 'auto' }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Typography variant="caption" color="text.disabled" sx={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              History
            </Typography>
            <Tooltip title="Reset">
              <IconButton size="small" onClick={reset} sx={{ p: 0.25 }}>
                <RefreshIcon sx={{ fontSize: '0.9rem' }} />
              </IconButton>
            </Tooltip>
          </Box>
          {history.map((entry, i) => (
            <Box
              key={i}
              sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.6, borderBottom: i < history.length - 1 ? '1px solid' : 'none', borderColor: 'divider' }}
            >
              <Typography variant="caption" color="text.disabled" sx={{ minWidth: 20 }}>#{entry.rep}</Typography>
              <Chip
                label={entry.response}
                size="small"
                color={entry.response === 'Easy' ? 'success' : 'error'}
                sx={{ fontSize: '0.7rem', height: 20 }}
              />
              <Typography variant="body2" color="text.secondary">
                Next review in {intervalLabel(entry.interval)}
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
    <CssBaseline />
    <AlgorithmSimulation />
  </ThemeProvider>
);

export default SpacedRepetitionSimulation;

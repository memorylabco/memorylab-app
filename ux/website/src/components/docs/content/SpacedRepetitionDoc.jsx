import React, { useState } from 'react';
import { Box, Typography, Divider, Paper, Button, Chip, Tooltip, IconButton } from '@mui/material';
import RefreshIcon from '@mui/icons-material/RefreshOutlined';
import { calculateReviewData, initializeReviewData } from '@shared/utils/asrs/asrs';

export const meta = {
  href: '/docs/spaced-repetition',
  section: 'Revise',
  order: 2,
  label: 'Spaced Repetition',
  description: "Learn how memory lab's SM-2 style algorithm adjusts review intervals and ease factors based on Easy and Hard ratings.",
};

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
      {/* Stats */}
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

      {/* Next review */}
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

      {/* Buttons */}
      <Box
        sx={{
          px: 3,
          py: 2,
          display: 'flex',
          gap: 2,
          borderBottom: history.length > 0 ? '1px solid' : 'none',
          borderColor: 'divider',
        }}
      >
        <Button variant="outlined" color="inherit" onClick={() => handle('Hard')} sx={{ flex: 1 }}>
          Hard
        </Button>
        <Button variant="contained" color="primary" onClick={() => handle('Easy')} sx={{ flex: 1 }}>
          Easy
        </Button>
      </Box>

      {/* History */}
      {history.length > 0 && (
        <Box sx={{ px: 3, py: 1.5, maxHeight: 220, overflowY: 'auto' }}>
          {history.map((entry, i) => (
            <Box
              key={i}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                py: 0.75,
                borderBottom: i < history.length - 1 ? '1px solid' : 'none',
                borderColor: 'divider',
              }}
            >
              <Typography variant="caption" color="text.disabled" sx={{ minWidth: 24 }}>
                #{entry.rep}
              </Typography>
              <Chip
                label={entry.response}
                size="small"
                color={entry.response === 'Easy' ? 'primary' : 'default'}
                sx={{ fontSize: '0.7rem', height: 20 }}
              />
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

const CompareTable = () => (
  <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2, overflow: 'hidden', mb: 4 }}>
    <Box sx={{ display: 'flex', bgcolor: 'action.hover' }}>
      <Box sx={{ flex: 2, px: 2, py: 1 }} />
      {['Easy', 'Hard'].map((col, i) => (
        <Box key={col} sx={{ flex: 1.5, px: 2, py: 1, borderLeft: '1px solid', borderColor: 'divider' }}>
          <Typography variant="caption" sx={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            {col}
          </Typography>
        </Box>
      ))}
    </Box>
    {[
      { label: 'Interval multiplier', easy: '× ease factor', hard: '× 1.2' },
      { label: 'Ease factor change', easy: '+0.10', hard: '−0.15' },
      { label: 'Growth rate', easy: 'Aggressive', hard: 'Conservative' },
    ].map((row, i) => (
      <Box
        key={row.label}
        sx={{ display: 'flex', borderTop: '1px solid', borderColor: 'divider', bgcolor: i % 2 === 1 ? 'action.hover' : 'transparent' }}
      >
        <Box sx={{ flex: 2, px: 2, py: 1.25 }}>
          <Typography variant="body2" color="text.secondary">{row.label}</Typography>
        </Box>
        <Box sx={{ flex: 1.5, px: 2, py: 1.25, borderLeft: '1px solid', borderColor: 'divider' }}>
          <Typography variant="body2">{row.easy}</Typography>
        </Box>
        <Box sx={{ flex: 1.5, px: 2, py: 1.25, borderLeft: '1px solid', borderColor: 'divider' }}>
          <Typography variant="body2">{row.hard}</Typography>
        </Box>
      </Box>
    ))}
  </Box>
);

const SpacedRepetitionDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      How Spaced Repetition Works
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      memory lab uses an SM-2 style algorithm that schedules each note individually — click Easy or
      Hard below to see how the interval and ease factor change.
    </Typography>

    <AlgorithmSimulation />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      The interval
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      The interval is the number of days before a note comes back for review. It starts at 1 day and
      grows after each review. An Easy rating multiplies the interval by the note's ease factor —
      so a well-known note grows quickly. A Hard rating multiplies by a fixed 1.2, keeping growth
      slow until the note is more reliably recalled.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      The ease factor
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Every note carries an ease factor — a per-note multiplier that reflects how well you know it.
      It starts at 2.5 (the maximum). Each Easy rating nudges it up by 0.10; each Hard rating
      nudges it down by 0.15, with a floor of 1.3. A note you consistently find Easy maintains a
      high ease factor and grows to long review intervals fast. A note you find Hard drifts toward
      1.3, where intervals barely grow — the algorithm keeps returning it until it sticks.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Easy vs Hard
    </Typography>
    <CompareTable />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        A new note always starts at interval 1 — it appears the next day regardless of how easy it feels.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Consistent Easy ratings compound fast: 1 day → 3 → 8 → 20 → 50 days with a 2.5 ease factor.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Consistent Hard ratings keep the ease factor low, so the note returns frequently — this is by
        design; the algorithm treats it as not yet learned.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        The ease factor is per-note — a difficult note doesn't affect the schedule of any other note
        in your library.
      </Typography>
    </Box>
  </Box>
);

export default SpacedRepetitionDoc;

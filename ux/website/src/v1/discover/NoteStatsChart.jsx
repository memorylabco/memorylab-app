import React from 'react';
import {
  Box,
  Typography
} from '@mui/material';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';

const CATEGORIES = [
  { key: 'new',        label: 'New',        color: '#bdbdbd' },
  { key: 'learning',   label: 'Learning',   color: '#fba73b' },
  { key: 'relearning', label: 'Relearning', color: '#ef5350' },
  { key: 'young',      label: 'Young',      color: '#81c784' },
  { key: 'mature',     label: 'Mature',     color: '#388e3c' },
];

const NoteStatsChart = ({
  newCount = 0,
  learningCount = 0,
  relearningCount = 0,
  youngCount = 0,
  matureCount = 0,
}) => {
  const counts = { new: newCount, learning: learningCount, relearning: relearningCount, young: youngCount, mature: matureCount };
  const totalCount = newCount + learningCount + relearningCount + youngCount + matureCount;

  if (totalCount === 0) return null;

  const chartData = CATEGORIES
    .map(cat => ({ ...cat, value: counts[cat.key] }))
    .filter(item => item.value > 0);

  return (
    <Box>
      {/* Full donut with rounded slice caps + padding angle, per
          https://recharts.github.io/en-US/examples/PieChartWithPaddingAngle.
          cornerRadius is a small FIXED pixel value here, not a percentage - the
          reference example's cornerRadius="50%" is computed relative to the ring's
          thickness (outerRadius - innerRadius), not each slice's own arc length, so a
          thin slice (e.g. ~1% of the total, only a few degrees wide) can't
          geometrically fit that much rounding on both of its ends and renders as a
          broken/self-intersecting shape instead of a clean pill. A small absolute
          radius stays well within what even a 1%-sized slice's arc can support at
          this chart's size, so every slice rounds cleanly regardless of proportion.
          Sizing uses the classic <ResponsiveContainer> wrapper, not recharts v3's
          newer `responsive` prop on <PieChart> - that newer API silently rendered
          nothing at all (no DOM output, no error) in the website's Astro/island
          environment, even though it worked fine in webapp/chrome-extension.
          ResponsiveContainer is the long-proven mechanism across all three apps.
          Colors are still applied via explicit <Cell> rather than a `fill` field on
          each data entry (as the reference example does without Cell) - that's the
          proven pattern already used elsewhere in this codebase. */}
      <Box sx={{ position: 'relative', width: '100%', maxWidth: 220, mx: 'auto' }}>
        <ResponsiveContainer width="100%" height={220}>
          <PieChart>
            <Pie
              data={chartData}
              innerRadius="55%"
              outerRadius="95%"
              cornerRadius={3}
              paddingAngle={2}
              dataKey="value"
              animationDuration={500}
              animationBegin={0}
            >
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>

        {/* Center text overlay */}
        <Box
          sx={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            textAlign: 'center',
            pointerEvents: 'none'
          }}
        >
          <Typography variant="h3" sx={{ fontWeight: 'bold', lineHeight: 1 }}>
            {totalCount}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Total Notes
          </Typography>
        </Box>
      </Box>

      {/* Legend */}
      <Box sx={{ display: 'flex', justifyContent: 'center', gap: 2, mb: 2, mt: 2, flexWrap: 'wrap', maxWidth: 320, mx: 'auto' }}>
        {CATEGORIES.map(cat => (
          <Box key={cat.key} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Box sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: cat.color }} />
            <Typography variant="body2" color="text.secondary">
              {cat.label} ({counts[cat.key]})
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
};

export default NoteStatsChart;

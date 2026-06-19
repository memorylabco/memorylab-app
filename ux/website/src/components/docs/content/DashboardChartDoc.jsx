import React from 'react';
import { Box, Typography, Divider, Chip } from '@mui/material';
import NoteStatsChart from '@shared/components/discover/NoteStatsChart';

export const meta = {
  href: '/docs/progress',
  section: 'Tools',
  order: 1,
  label: 'Progress Chart',
  description: 'See how your notes progress through five learning stages on your dashboard.',
};

const StagesDiagram = () => (
  <Box sx={{ my: 4 }}>
    <svg
      viewBox="0 0 560 200"
      width="100%"
      style={{ maxWidth: 560, display: 'block', margin: '0 auto' }}
      role="img"
      aria-label="Learning stages flow diagram"
    >
      <defs>
        <marker id="arr" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
          <polygon points="0 0, 8 3, 0 6" fill="#757575" />
        </marker>
      </defs>

      {/* New */}
      <rect x="15" y="40" width="85" height="42" rx="5" fill="#bdbdbd" fillOpacity="0.12" stroke="#bdbdbd" strokeWidth="1.5" />
      <text x="57" y="67" textAnchor="middle" fontSize="14" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#bdbdbd">New</text>

      {/* Learning */}
      <rect x="150" y="40" width="120" height="42" rx="5" fill="#fba73b" fillOpacity="0.12" stroke="#fba73b" strokeWidth="1.5" />
      <text x="210" y="67" textAnchor="middle" fontSize="14" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">Learning</text>

      {/* Relearning — below Learning */}
      <rect x="142" y="138" width="136" height="42" rx="5" fill="#ef5350" fillOpacity="0.12" stroke="#ef5350" strokeWidth="1.5" />
      <text x="210" y="165" textAnchor="middle" fontSize="14" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#ef5350">Relearning</text>

      {/* Young */}
      <rect x="320" y="40" width="90" height="42" rx="5" fill="#81c784" fillOpacity="0.12" stroke="#81c784" strokeWidth="1.5" />
      <text x="365" y="67" textAnchor="middle" fontSize="14" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#81c784">Young</text>

      {/* Mature */}
      <rect x="460" y="40" width="85" height="42" rx="5" fill="#388e3c" fillOpacity="0.12" stroke="#388e3c" strokeWidth="1.5" />
      <text x="502" y="67" textAnchor="middle" fontSize="14" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#388e3c">Mature</text>

      {/* Arrow: New → Learning */}
      <line x1="101" y1="61" x2="148" y2="61" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr)" />

      {/* Arrow: Learning → Relearning (down, offset right, Hard) */}
      <line x1="218" y1="83" x2="218" y2="136" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr)" />
      <text x="223" y="112" fontSize="12" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">Hard</text>

      {/* Arrow: Relearning → Learning (up, offset left) */}
      <line x1="202" y1="136" x2="202" y2="83" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr)" />

      {/* Arrow: Learning → Young */}
      <line x1="271" y1="61" x2="318" y2="61" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr)" />

      {/* Arrow: Young → Mature */}
      <line x1="411" y1="61" x2="458" y2="61" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr)" />
    </svg>
  </Box>
);

const CATEGORIES = [
  {
    color: '#bdbdbd',
    name: 'New',
    description: "Notes you haven't reviewed yet. They're waiting to enter your study schedule.",
  },
  {
    color: '#fba73b',
    name: 'Learning',
    description: "Notes seen recently that you're actively building into memory. They appear frequently for review.",
  },
  {
    color: '#ef5350',
    name: 'Relearning',
    description: "Notes you've been consistently finding difficult. The system brings them back more often to help you solidify them.",
  },
  {
    color: '#81c784',
    name: 'Young',
    description: "Notes you're reviewing with growing confidence. Review intervals are between 1 and 3 weeks.",
  },
  {
    color: '#388e3c',
    name: 'Mature',
    description: "Notes you've internalized well, with review intervals beyond 3 weeks. These represent solid long-term memory.",
  },
];

const Dot = ({ color }) => (
  <Box
    sx={{
      width: 14,
      height: 14,
      borderRadius: '50%',
      bgcolor: color,
      flexShrink: 0,
      mt: '3px',
    }}
  />
);

const SCENARIOS = [
  { label: 'Just starting',      new: 20, learning: 3,  relearning: 0, young: 0,  mature: 0  },
  { label: 'Building habits',    new: 8,  learning: 12, relearning: 4, young: 10, mature: 6  },
  { label: 'Established library',new: 3,  learning: 6,  relearning: 2, young: 28, mature: 61 },
];

const ChartSimulation = () => {
  const [idx, setIdx] = React.useState(0);
  const s = SCENARIOS[idx];
  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 2,
        p: 3,
        my: 4,
      }}
    >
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
      <NoteStatsChart
        newCount={s.new}
        learningCount={s.learning}
        relearningCount={s.relearning}
        youngCount={s.young}
        matureCount={s.mature}
      />
    </Box>
  );
};

const DashboardChartDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Progress Chart
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      The semi-circle chart on your dashboard gives you a live snapshot of where your notes sit in your memory. It divides all your notes into five stages, inspired by Anki's learning model, so you can see at a glance how your knowledge base is maturing.
    </Typography>

    <ChartSimulation />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      The five stages
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
      Every note in your collection falls into exactly one stage, determined by how many times you've reviewed it and how the system has scheduled it.
    </Typography>

    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, mb: 3 }}>
      {CATEGORIES.map((cat) => (
        <Box key={cat.name} sx={{ display: 'flex', gap: 2 }}>
          <Dot color={cat.color} />
          <Box>
            <Typography variant="subtitle1" sx={{ color: cat.color }}>
              {cat.name}
            </Typography>
            <Typography variant="body1" color="text.secondary">
              {cat.description}
            </Typography>
          </Box>
        </Box>
      ))}
    </Box>

    <StagesDiagram />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      How notes move between stages
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Each time you review a note, the system adjusts how far into the future it schedules the next review — this gap is called the <em>interval</em>.
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 2, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Answering <strong>Easy</strong> pushes the interval further out — the note starts appearing less often.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Answering <strong>Hard</strong> keeps the interval short — the note comes back sooner.
      </Typography>
    </Box>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      A note's stage reflects where it sits in this progression. The longer its current interval, the more established it is in your memory.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        A note typically reaches <strong>Young</strong> after 2–3 Easy reviews (~1 week).
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        It becomes <strong>Mature</strong> after around 4 reviews (~1 month best case).
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        A high <strong>Relearning</strong> count signals notes that need extra attention — consider simplifying them or adding more context.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        The goal is to grow your <strong>Mature</strong> count — that's knowledge you've truly retained.
      </Typography>
    </Box>
  </Box>
);

export default DashboardChartDoc;

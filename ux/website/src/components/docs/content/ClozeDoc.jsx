import React, { useState } from 'react';
import { Box, Typography, Divider } from '@mui/material';
import ClozeCard from '@shared/revision/ClozeCard';

export const meta = {
  href: '/docs/cloze',
  section: 'Revise',
  order: 4,
  label: 'Cloze',
  description: 'Cloze cards blank out specific words inside a sentence, testing recall in context.',
};

const DEMO_NOTE = {
  id: 'cloze-demo',
  cloze: {
    title: 'The forgetting curve',
    text: 'Without review, roughly {{70%}} of new information is forgotten within {{24 hours}} of first learning it.',
  },
};

const ClozeDemo = () => {
  const [isRevealed, setIsRevealed] = useState(false);

  return (
    <Box sx={{ mb: 4 }}>
      <ClozeCard
        note={DEMO_NOTE}
        isRevealed={isRevealed}
        onRevealToggle={() => setIsRevealed((r) => !r)}
      />
    </Box>
  );
};

const ClozeDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Cloze
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      A cloze card blanks out one or more words inside a sentence, so you recall the missing piece in
      the context it actually appears in, rather than as an isolated question and answer.
    </Typography>

    <ClozeDemo />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      The blank syntax
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Wrap the answer in double curly braces — <strong>{'{{answer}}'}</strong> — anywhere inside the
      text. Before reveal, each blank renders as a grey block sized to the answer's length; after
      reveal, the answer appears highlighted in place.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      When to use cloze over a flashcard
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Cloze fits better when the term only makes sense within its surrounding sentence — a date, a
      formula, a specific word in a quote — where a flashcard's separate front/back split would lose
      that context. Cloze cards are scheduled by the same spaced repetition system as flashcards and
      revision notes.
    </Typography>
  </Box>
);

export default ClozeDoc;

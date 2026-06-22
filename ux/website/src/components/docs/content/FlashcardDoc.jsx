import React, { useState } from 'react';
import { Box, Typography, Divider } from '@mui/material';
import FlashCard from '@shared/revision/FlashCard';

export const meta = {
  href: '/docs/flashcards',
  section: 'Revise',
  order: 3,
  label: 'Flashcards',
  description: 'Flashcards test recall with a question side and an answer side, plus an optional hint.',
};

const DEMO_NOTE = {
  id: 'flashcard-demo',
  flashcard: {
    front: 'What is the **forgetting curve**?',
    back: 'A description of how memory retention drops over time without reinforcement — sharpest in the first 24 hours, then leveling off.',
    hint: 'Hermann Ebbinghaus, 1885.',
  },
};

const FlashcardDemo = () => {
  const [isRevealed, setIsRevealed] = useState(false);

  return (
    <Box sx={{ mb: 4 }}>
      <FlashCard
        note={DEMO_NOTE}
        isRevealed={isRevealed}
        onRevealToggle={() => setIsRevealed((r) => !r)}
      />
    </Box>
  );
};

const FlashcardDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Flashcards
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      A flashcard splits a note into a question side and an answer side, so revision sessions test
      whether you can recall the answer before showing it to you.
    </Typography>

    <FlashcardDemo />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Front, back, and hint
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      The <strong>front</strong> holds the question or prompt; the <strong>back</strong> holds the
      answer, revealed with a flip when you click <strong>Reveal Answer</strong>. An optional
      <strong> hint</strong> can be shown without flipping the card, useful for a partial nudge before
      you give up and reveal the full answer.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      When to use a flashcard
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Flashcards work best for self-contained question-and-answer pairs — a definition, a translation,
      a fact. Like any other note, flashcards are scheduled by the same spaced repetition system: rate
      <strong> Easy</strong> or <strong>Hard</strong> after revealing the answer to control when the
      card comes back.
    </Typography>
  </Box>
);

export default FlashcardDoc;

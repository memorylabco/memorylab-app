import React from 'react';
import { Box, Typography, Divider } from '@mui/material';

export const meta = {
  href: '/docs/library/deck',
  section: 'Organize',
  order: 2,
  label: 'Decks',
  description: 'Decks group notes within a Topic for focused study and review sessions.',
};

const DeckFlowDiagram = () => (
  <Box sx={{ my: 4, display: 'flex', justifyContent: 'center' }}>
    <svg
      viewBox="0 0 560 120"
      width="100%"
      style={{ maxWidth: 560, display: 'block', margin: '0 auto' }}
      role="img"
      aria-label="Deck workflow: Topic to Deck to Notes to Review"
    >
      <defs>
        <marker id="arr-deck" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
          <polygon points="0 0, 8 3, 0 6" fill="#757575" />
        </marker>
      </defs>

      {/* Topic */}
      <rect x="10" y="35" width="100" height="42" rx="5" fill="#616161" fillOpacity="0.08" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="60" y="60" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fill="#616161">Topic</text>

      <line x1="111" y1="56" x2="148" y2="56" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr-deck)" />

      {/* Deck */}
      <rect x="150" y="35" width="100" height="42" rx="5" fill="#fba73b" fillOpacity="0.12" stroke="#fba73b" strokeWidth="1.5" />
      <text x="200" y="53" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">Deck</text>
      <text x="200" y="70" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">group of notes</text>

      <line x1="251" y1="56" x2="288" y2="56" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr-deck)" />

      {/* Notes */}
      <rect x="290" y="35" width="100" height="42" rx="5" fill="#616161" fillOpacity="0.08" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="340" y="53" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fill="#616161">Notes</text>
      <text x="340" y="70" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">scoped to deck</text>

      <line x1="391" y1="56" x2="428" y2="56" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr-deck)" />

      {/* Review */}
      <rect x="430" y="35" width="110" height="42" rx="5" fill="#388e3c" fillOpacity="0.10" stroke="#388e3c" strokeWidth="1.5" />
      <text x="485" y="53" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#388e3c">Review</text>
      <text x="485" y="70" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">study session</text>
    </svg>
  </Box>
);

const DeckDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Decks
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      A Deck is the home of your notes. Every note belongs to a Deck, and every Deck belongs to
      a Topic. Use Decks to break a large subject into smaller, reviewable chunks — one Deck per
      chapter, unit, or theme.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      How Decks relate to Topics
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Every Deck belongs to exactly one Topic, and every note belongs to exactly one Deck.
      A Topic can hold as many Decks as you need. Notes added inside a Deck are scoped to that
      Deck and do not appear in any other Deck, though they remain searchable across your entire
      library.
    </Typography>

    <DeckFlowDiagram />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Creating a Deck
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Open a Topic and switch to the <strong>Decks</strong> tab. Click <strong>+ New Deck</strong>{' '}
      to create one. Give it a descriptive name — for example, inside a <em>Spanish</em> Topic you
      might create Decks called <em>Vocabulary</em>, <em>Grammar</em>, and <em>Pronunciation</em>.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Adding notes to a Deck
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Click into a Deck to open it. Use the note input at the top to add new notes directly —
      they are automatically associated with that Deck. You can also move existing notes from
      one Deck to another using the note's action menu.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Reviewing a Deck
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Memory Lab's spaced repetition scheduler surfaces notes when they are due for review.
      Because a Deck groups related notes together, your review session stays focused on one
      area of study at a time rather than jumping between unrelated material.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Aim for Decks of 20–50 notes. Smaller Decks are easier to review in a single sitting;
        larger ones may be worth splitting further.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Name Decks after the unit of study rather than the date you created them — names like
        <em> Chapter 3</em> or <em>Week 2 vocabulary</em> age better than <em>New deck</em>.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Moving a note between Decks does not affect its review schedule — progress is tied to
        the note, not its location.
      </Typography>
    </Box>
  </Box>
);

export default DeckDoc;

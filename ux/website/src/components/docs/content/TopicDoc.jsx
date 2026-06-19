import React from 'react';
import { Box, Typography, Divider } from '@mui/material';
import CreateNewFolderOutlinedIcon from '@mui/icons-material/CreateNewFolderOutlined';

export const meta = {
  href: '/docs/library/topic',
  section: 'Organize',
  order: 1,
  label: 'Topics',
  description: 'Topics organise your library — the top-level container for notes, decks, pages, and documents.',
};

const HierarchyDiagram = () => (
  <Box sx={{ my: 4, display: 'flex', justifyContent: 'center' }}>
    <svg
      viewBox="0 0 520 130"
      width="100%"
      style={{ maxWidth: 520, display: 'block', margin: '0 auto' }}
      role="img"
      aria-label="Topic content hierarchy"
    >
      <defs>
        <marker id="arr-topic" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
          <polygon points="0 0, 8 3, 0 6" fill="#9e9e9e" />
        </marker>
      </defs>

      {/* Topic box */}
      <rect x="10" y="44" width="110" height="42" rx="5" fill="#fba73b" fillOpacity="0.12" stroke="#fba73b" strokeWidth="1.5" />
      <text x="65" y="69" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">Topic</text>

      {/* Branch lines from Topic right-edge (120, 65) to each child */}
      <line x1="120" y1="65" x2="155" y2="26" stroke="#bdbdbd" strokeWidth="1.5" markerEnd="url(#arr-topic)" />
      <line x1="120" y1="65" x2="155" y2="65" stroke="#bdbdbd" strokeWidth="1.5" markerEnd="url(#arr-topic)" />
      <line x1="120" y1="65" x2="155" y2="104" stroke="#bdbdbd" strokeWidth="1.5" markerEnd="url(#arr-topic)" />

      {/* Decks */}
      <rect x="160" y="10" width="100" height="32" rx="5" fill="#616161" fillOpacity="0.07" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="210" y="30" textAnchor="middle" fontSize="12" fontFamily="Open Sans, sans-serif" fill="#616161">Decks</text>

      {/* Pages */}
      <rect x="160" y="49" width="100" height="32" rx="5" fill="#616161" fillOpacity="0.07" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="210" y="69" textAnchor="middle" fontSize="12" fontFamily="Open Sans, sans-serif" fill="#616161">Pages</text>

      {/* Documents */}
      <rect x="160" y="88" width="100" height="32" rx="5" fill="#616161" fillOpacity="0.07" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="210" y="108" textAnchor="middle" fontSize="12" fontFamily="Open Sans, sans-serif" fill="#616161">Documents</text>
    </svg>
  </Box>
);

const TopicDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Topics
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      A Topic is the primary way to organise your library. Think of it as a subject area or
      project — everything you capture around that theme lives inside it.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      What a Topic contains
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Each Topic is a self-contained workspace that holds three types of content:
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1.5 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Decks</strong> — groups of notes for focused study sessions. Notes always live
        inside a Deck; a Topic can have as many Decks as you like.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Pages</strong> — rich-text documents for long-form writing, outlines, or
        reference material related to the Topic.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Documents</strong> — uploaded or linked source materials that provide context
        for the notes you capture.
      </Typography>
    </Box>

    <HierarchyDiagram />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Creating a Topic
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Open the sidebar and click the <CreateNewFolderOutlinedIcon sx={{ fontSize: '1.2rem', verticalAlign: 'middle', mx: 0.5 }} /> button. Give the Topic a name
      that reflects the subject — for example, <em>Spanish</em>, <em>Machine Learning</em>, or
      <em>Project Alpha</em>. The Topic appears in your library immediately and is ready to receive content.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Navigating inside a Topic
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Clicking a Topic in the sidebar opens its workspace. The view is split into tabs —
      switch between <strong>Decks</strong>, <strong>Notes</strong>, <strong>Pages</strong>, and
      <strong>Documents</strong> to see the content of each type. The breadcrumb in the top bar
      always shows which Topic you are in.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Keep Topics broad — one per subject or project. Use Decks inside a Topic to add
        finer-grained structure.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Notes can only belong to one Deck at a time. If a note is relevant to multiple
        subjects, use Tags to cross-reference it.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Pages inside a Topic are great for summarising key concepts before a review session.
      </Typography>
    </Box>
  </Box>
);

export default TopicDoc;

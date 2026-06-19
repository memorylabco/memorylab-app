import React from 'react';
import { Box, Typography, Divider } from '@mui/material';
import NoteGraph from '@shared/components/graph/NoteGraph';

export const meta = {
  href: '/docs/connections',
  section: 'Tools',
  order: 2,
  label: 'Connections',
  description: 'Explore your notes as a force-directed graph and discover connections between ideas.',
};

const MOCK_NOTES = [
  { id: 'n1',  title: 'Spaced Repetition',    content: '[[n2|Active Recall]] drives retention. See [[n3|Memory Palace]] and [[n4|Forgetting Curve]].' },
  { id: 'n2',  title: 'Active Recall',         content: 'Works with [[n1|Spaced Repetition]]. Related to [[n5|Retrieval Practice]].' },
  { id: 'n3',  title: 'Memory Palace',         content: 'Uses [[n6|Method of Loci]]. Connects to [[n1|Spaced Repetition]].' },
  { id: 'n4',  title: 'Forgetting Curve',      content: 'Described by [[n7|Ebbinghaus]]. Key for [[n1|Spaced Repetition]].' },
  { id: 'n5',  title: 'Retrieval Practice',    content: 'See [[n2|Active Recall]] and [[n8|Testing Effect]].' },
  { id: 'n6',  title: 'Method of Loci',        content: 'Core technique in [[n3|Memory Palace]].' },
  { id: 'n7',  title: 'Ebbinghaus',            content: 'Studied [[n4|Forgetting Curve]]. Related to [[n1|Spaced Repetition]].' },
  { id: 'n8',  title: 'Testing Effect',        content: 'Reinforces [[n5|Retrieval Practice]]. See [[Interleaving]] for spacing strategies.' },
  { id: 'n9',  title: 'Chunking',              content: 'Complements [[n2|Active Recall]] in working memory tasks.' },
  { id: 'n10', title: 'Elaborative Encoding',  content: 'Connects to [[n3|Memory Palace]] and [[n9|Chunking]].' },
];

const GraphSimulation = () => (
  <>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
      Try it — hover a node to highlight its connections.
    </Typography>
    <Box
      sx={{
        position: 'relative',
        width: '100%',
        height: 380,
        borderRadius: 2,
        border: '1px solid',
        borderColor: 'divider',
        overflow: 'hidden',
        mb: 4,
      }}
    >
      <NoteGraph notes={MOCK_NOTES} hoverColor="#fba73b" />
    </Box>
  </>
);

const NodeLegend = () => (
  <Box sx={{ my: 4, display: 'flex', justifyContent: 'center' }}>
    <svg
      viewBox="0 0 400 88"
      width="100%"
      style={{ maxWidth: 400, display: 'block', margin: '0 auto' }}
      role="img"
      aria-label="Node type legend: hovered note (orange), regular note (grey), ghost node (light grey dashed)"
    >
      {/* Edge between node 1 and node 2 */}
      <line x1="82" y1="36" x2="148" y2="36" stroke="#cccccc" strokeWidth="1.5" />

      {/* Node 1: hovered (orange) */}
      <circle cx="70" cy="36" r="9" fill="#fba73b" />
      <text x="70" y="60" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#757575">Note</text>
      <text x="70" y="75" textAnchor="middle" fontSize="10" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">(hovered)</text>

      {/* Node 2: regular note */}
      <circle cx="160" cy="36" r="7" fill="#757575" />
      <text x="160" y="60" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#757575">Note</text>

      {/* Divider */}
      <line x1="240" y1="8" x2="240" y2="68" stroke="#eeeeee" strokeWidth="1" />

      {/* Node 3: ghost (pending) */}
      <circle cx="310" cy="36" r="9" fill="#d4d4d4" stroke="#9e9e9e" strokeWidth="1.5" strokeDasharray="3 2" />
      <text x="310" y="60" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#757575">Ghost node</text>
      <text x="310" y="75" textAnchor="middle" fontSize="10" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">(pending link)</text>
    </svg>
  </Box>
);

const Code = ({ children }) => (
  <Box
    component="code"
    sx={{
      fontFamily: 'monospace',
      fontSize: '0.875em',
      bgcolor: 'action.hover',
      px: 0.75,
      py: 0.25,
      borderRadius: 1,
    }}
  >
    {children}
  </Box>
);

const ConnectionsDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Connections
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      A force-directed graph of all your notes and the <Code>[[wiki-links]]</Code> between them. Each node
      is a note; each edge is a link. Node size scales with connection count, so hubs stand out at a glance.
    </Typography>

    <GraphSimulation />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Opening the view
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 3, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Side panel</strong> — click the graph icon in the AI assistant panel header to switch from
        chat to the Connections tab.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Full-page</strong> — navigate to Connections from the app sidebar for a larger canvas.
      </Typography>
    </Box>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      When opened from the side panel after an AI chat interaction, the graph auto-focuses on that note and
      its direct connections. Changing any filter clears this focus.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Navigating the graph
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Zoom</strong> — scroll wheel.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Pan</strong> — click and drag on empty canvas.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Drag a node</strong> — repositions it; the simulation resumes on release.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Labels</strong> — fade in as you zoom; the hovered node's label is always visible.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Node types
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 1 }}>
      Hovering a node highlights it and dims everything not connected to it.
    </Typography>

    <NodeLegend />

    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Orange</strong> — the node currently under the pointer.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Grey</strong> — a regular note.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Light grey (dashed)</strong> — a ghost node: referenced by a pending <Code>[[link]]</Code>{' '}
        but not yet written.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Clicking a node
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Regular node</strong> — opens the note edit modal to read, edit, or start a review session.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Ghost node</strong> — opens the <strong>Create note</strong> modal with the title pre-filled.
        On submit, all pending <Code>[[title]]</Code> links resolve automatically.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Filtering the graph
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Open the settings popover (top-right) to filter what's shown:
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Search</strong> — by note title; neighbours of matched notes stay visible for context.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Topic / Deck</strong> — restricts the graph to notes in the selected topic or deck.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Show orphans</strong> — toggle off to hide unlinked notes and reduce visual noise.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Refresh</strong> — resets all node positions and re-runs the simulation from scratch.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Ghost nodes show gaps in your knowledge graph — click one to write the missing note.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Use the Topic or Deck filter before a review session to focus on what you're studying.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        The graph updates live — notes you create or edit elsewhere appear without a page refresh.
      </Typography>
    </Box>
  </Box>
);

export default ConnectionsDoc;

import React from 'react';
import { Box, Typography, Divider } from '@mui/material';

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
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      The Connections view is a force-directed graph of all your notes and the <Code>[[wiki-links]]</Code> between
      them. Each node is a note; each edge is a link. Node size scales with the number of connections,
      so well-linked notes stand out at a glance.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Opening the view
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      There are two ways to open the graph:
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 3, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Side panel</strong> — click the graph icon in the AI assistant panel header to switch from the
        chat view to the Connections tab. The panel stays open so you can move between the two views freely.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Full-page</strong> — navigate to Connections from the app sidebar for a larger canvas.
      </Typography>
    </Box>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      When you open the graph from the side panel after interacting with a note in the AI chat, the view
      automatically pre-filters to show that note and its direct connections. Changing any filter clears
      this focus.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Navigating the graph
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Zoom</strong> — scroll wheel; the transition is smooth and continuous.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Pan</strong> — click and drag on empty canvas.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Reposition a node</strong> — drag it; it rejoins the simulation when released.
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
        <strong>Grey</strong> — a regular note (default state, or connected to the hovered node).
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Light grey (dashed)</strong> — a ghost node: a note referenced by a pending <Code>[[link]]</Code>{' '}
        but not yet written.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Clicking a node
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      A short click (no drag) on a node opens a modal:
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Regular node</strong> — opens the note edit modal. Read, edit, or start a review session
        without leaving the graph.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Ghost node</strong> — opens the <strong>Create note</strong> modal with the title pre-filled.
        On submit, the ghost becomes a real node and all pending <Code>[[title]]</Code> links pointing to it
        resolve automatically.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Filtering the graph
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Open the settings popover (top-right of the graph) to filter what's shown:
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Search</strong> — filters by note title. Connected neighbours of matched notes stay visible
        so you don't lose context.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Topic / Deck</strong> — restricts the graph to notes in the selected topic or deck.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Show orphans</strong> — when off, hides notes with no links, reducing visual noise.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Refreshing the layout
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      The refresh button (in the settings popover) resets all node positions and re-runs the simulation
      from scratch. Use it if the graph becomes tangled after many edits.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Node size reflects connection count — large nodes are hubs worth revisiting.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Ghost nodes reveal gaps in your knowledge graph. Click any to write the missing note.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Use the Topic or Deck filter before a review session to focus only on the notes you're studying.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        The graph updates live — notes you create or edit elsewhere appear without a page refresh.
      </Typography>
    </Box>
  </Box>
);

export default ConnectionsDoc;

import React from 'react';
import { Box, Typography, Divider } from '@mui/material';

const LinkDiagram = () => (
  <Box sx={{ my: 4 }}>
    <svg
      viewBox="0 0 560 120"
      width="100%"
      style={{ maxWidth: 560, display: 'block', margin: '0 auto' }}
      role="img"
      aria-label="Note linking flow diagram"
    >
      <defs>
        <marker id="arr2" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
          <polygon points="0 0, 8 3, 0 6" fill="#757575" />
        </marker>
      </defs>

      {/* Step 1: Type [[ */}
      <rect x="10" y="35" width="110" height="42" rx="5" fill="#fba73b" fillOpacity="0.10" stroke="#fba73b" strokeWidth="1.5" />
      <text x="65" y="53" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">Type [[</text>
      <text x="65" y="70" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">opens search</text>

      {/* Arrow */}
      <line x1="121" y1="56" x2="168" y2="56" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr2)" />

      {/* Step 2: Search */}
      <rect x="170" y="35" width="120" height="42" rx="5" fill="#fba73b" fillOpacity="0.10" stroke="#fba73b" strokeWidth="1.5" />
      <text x="230" y="53" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">Search notes</text>
      <text x="230" y="70" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">by title or content</text>

      {/* Arrow */}
      <line x1="291" y1="56" x2="338" y2="56" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr2)" />

      {/* Step 3: Select */}
      <rect x="340" y="35" width="110" height="42" rx="5" fill="#fba73b" fillOpacity="0.10" stroke="#fba73b" strokeWidth="1.5" />
      <text x="395" y="53" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">Select a note</text>
      <text x="395" y="70" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">inserts link</text>

      {/* Arrow */}
      <line x1="451" y1="56" x2="498" y2="56" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr2)" />

      {/* Step 4: Rendered link */}
      <rect x="500" y="35" width="50" height="42" rx="5" fill="#388e3c" fillOpacity="0.10" stroke="#388e3c" strokeWidth="1.5" />
      <text x="525" y="60" textAnchor="middle" fontSize="12" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#388e3c">Link</text>
    </svg>
  </Box>
);

const Step = ({ number, title, children }) => (
  <Box sx={{ display: 'flex', gap: 2, mb: 3 }}>
    <Box
      sx={{
        width: 28,
        height: 28,
        borderRadius: '50%',
        bgcolor: 'primary.main',
        color: '#fff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        mt: '2px',
      }}
    >
      <Typography variant="caption" sx={{ fontWeight: 700, lineHeight: 1 }}>
        {number}
      </Typography>
    </Box>
    <Box>
      <Typography variant="subtitle1" gutterBottom>
        {title}
      </Typography>
      {children}
    </Box>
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

const LinkingNotesDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Linking Notes
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Note links let you connect related notes together using a simple <Code>[[wiki-style]]</Code> syntax.
      Links are clickable and always reflect the latest title of the referenced note.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Creating a link
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
      Links are created inline while writing. The process takes three steps.
    </Typography>

    <Step number="1" title="Type [[ to open the search popover">
      <Typography variant="body1" color="text.secondary">
        As soon as you type the second <Code>[</Code>, the brackets auto-close to <Code>[[]]</Code> and a
        search popover appears. Start typing to filter your notes by title or content.
      </Typography>
    </Step>

    <Step number="2" title="Search for the note you want to link">
      <Typography variant="body1" color="text.secondary">
        The popover shows up to 20 matching notes as you type. Use the <Code>↑</Code> and <Code>↓</Code> arrow
        keys to move through results, or click directly on a note.
      </Typography>
    </Step>

    <Step number="3" title="Press Enter or click to insert the link">
      <Typography variant="body1" color="text.secondary">
        The <Code>[[...]]</Code> placeholder is replaced with a styled link showing the note's title.
        Press <Code>Esc</Code> at any point to dismiss the popover and leave plain text instead.
      </Typography>
    </Step>

    <LinkDiagram />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Editing a link
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Move your keyboard cursor into an existing link and the <Code>[[</Code> and <Code>]]</Code> brackets
      reappear around the text. You can then edit the display text directly, or delete the text and
      retype <Code>[[</Code> to search for a different note.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Moving the cursor away hides the brackets again, returning to the clean linked view.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Navigating to a linked note
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Click any link to open the referenced note in a modal. From there you can read, edit, or
      start a review session for that note without leaving your current context.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        The search matches both <strong>titles</strong> and <strong>content</strong>, so you don't need to remember the exact title.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Linking related notes before a review session helps surface connections and strengthens recall.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        A note can be linked from as many other notes as you like — links are one-directional but there's no limit on incoming references.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        If you rename a note, existing links keep working — the link stores the note's ID, not its title.
      </Typography>
    </Box>
  </Box>
);

export default LinkingNotesDoc;

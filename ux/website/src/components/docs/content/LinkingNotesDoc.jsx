import React from 'react';
import { Box, Typography, Divider, Link } from '@mui/material';

export const meta = {
  href: '/docs/linking-notes',
  section: 'Capture',
  order: 2,
  label: 'Linking Notes',
  description: 'Link notes together using wiki-style [[...]] syntax.',
};

const LinkDiagram = () => (
  <Box sx={{ my: 4, display: 'flex', justifyContent: 'center' }}>
    <svg
      viewBox="0 0 600 185"
      width="100%"
      style={{ maxWidth: 600, display: 'block', margin: '0 auto' }}
      role="img"
      aria-label="Note linking flow diagram showing match and no-match paths"
    >
      <defs>
        <marker id="arr-main" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
          <polygon points="0 0, 8 3, 0 6" fill="#757575" />
        </marker>
        <marker id="arr-pending" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
          <polygon points="0 0, 8 3, 0 6" fill="#9e9e9e" />
        </marker>
      </defs>

      {/* Box 1: Type [[ */}
      <rect x="5" y="15" width="100" height="42" rx="5" fill="#fba73b" fillOpacity="0.10" stroke="#fba73b" strokeWidth="1.5" />
      <text x="55" y="33" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">Type [[</text>
      <text x="55" y="50" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">opens search</text>

      {/* Arrow B1 → B2 */}
      <line x1="105" y1="36" x2="145" y2="36" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr-main)" />

      {/* Box 2: Search notes */}
      <rect x="148" y="15" width="120" height="42" rx="5" fill="#fba73b" fillOpacity="0.10" stroke="#fba73b" strokeWidth="1.5" />
      <text x="208" y="33" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">Search notes</text>
      <text x="208" y="50" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">by title or content</text>

      {/* Arrow B2 → B3 (match path) */}
      <line x1="268" y1="30" x2="312" y2="30" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr-main)" />
      <text x="290" y="24" textAnchor="middle" fontSize="9" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">match</text>

      {/* Box 3: Select note */}
      <rect x="315" y="15" width="110" height="42" rx="5" fill="#fba73b" fillOpacity="0.10" stroke="#fba73b" strokeWidth="1.5" />
      <text x="370" y="33" textAnchor="middle" fontSize="13" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">Select note</text>
      <text x="370" y="50" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">inserts link</text>

      {/* Arrow B3 → B4 */}
      <line x1="425" y1="36" x2="469" y2="36" stroke="#757575" strokeWidth="1.5" markerEnd="url(#arr-main)" />

      {/* Box 4: Active link (green) */}
      <rect x="472" y="15" width="120" height="42" rx="5" fill="#388e3c" fillOpacity="0.10" stroke="#388e3c" strokeWidth="1.5" />
      <text x="532" y="33" textAnchor="middle" fontSize="12" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#388e3c">Active link</text>
      <text x="532" y="50" textAnchor="middle" fontSize="10" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">click to open</text>

      {/* Branch: no match path — L-shaped dashed line */}
      <polyline
        points="208,57 208,146 313,146"
        fill="none"
        stroke="#9e9e9e"
        strokeWidth="1.5"
        strokeDasharray="4 3"
        markerEnd="url(#arr-pending)"
      />
      <text x="218" y="108" textAnchor="start" fontSize="9" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">no match</text>

      {/* Box 5: Link "title" option */}
      <rect x="315" y="125" width="110" height="42" rx="5" fill="#9e9e9e" fillOpacity="0.08" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="370" y="143" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#757575">Link "title"</text>
      <text x="370" y="160" textAnchor="middle" fontSize="10" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">from popover</text>

      {/* Arrow B5 → B6 */}
      <line x1="425" y1="146" x2="469" y2="146" stroke="#9e9e9e" strokeWidth="1.5" markerEnd="url(#arr-pending)" />

      {/* Box 6: Pending link (grey, dashed border) */}
      <rect x="472" y="125" width="120" height="42" rx="5" fill="#9e9e9e" fillOpacity="0.08" stroke="#9e9e9e" strokeWidth="1.5" strokeDasharray="4 3" />
      <text x="532" y="143" textAnchor="middle" fontSize="12" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#9e9e9e">[[pending]]</text>
      <text x="532" y="160" textAnchor="middle" fontSize="10" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">click to create</text>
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
      Connect related notes using the <Code>[[wiki-style]]</Code> syntax. Links are clickable and always
      show the note's current title. You can also insert a <strong>pending link</strong> for a note that
      doesn't exist yet — it appears in grey and resolves automatically once the note is created.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Creating a link
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
      Links are created inline in three steps.
    </Typography>

    <Step number="1" title="Type [[ to open the search popover">
      <Typography variant="body1" color="text.secondary">
        Typing the second <Code>[</Code> auto-closes the brackets to <Code>[[]]</Code> and opens a search
        popover. Start typing to filter by title or content.
      </Typography>
    </Step>

    <Step number="2" title="Search for the note you want to link">
      <Typography variant="body1" color="text.secondary">
        The popover shows up to 20 matches as you type. Use <Code>↑</Code> / <Code>↓</Code> to navigate,
        or click a note directly.
      </Typography>
    </Step>

    <Step number="3" title="Select a note, or insert a pending link">
      <Typography variant="body1" color="text.secondary">
        Press <Code>Enter</Code> or click a result to insert the link. If no notes match, a{' '}
        <strong>Link "[title]"</strong> option appears highlighted — press <Code>Enter</Code> to insert a
        pending link. Press <Code>Esc</Code> to dismiss without inserting.
      </Typography>
    </Step>

    <LinkDiagram />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Pending links
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      A pending link references a note that doesn't exist yet — write first, create the note later.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Pending links appear in grey. Clicking one opens the <strong>Create note</strong> modal with the
      title pre-filled. On submit, every matching <Code>[[title]]</Code> across all your notes resolves
      to an active link automatically.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Editing a link
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Place the cursor inside a link and the <Code>[[</Code> <Code>]]</Code> brackets reappear. Edit the
      display text directly, or delete it and retype <Code>[[</Code> to search for a different note.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Moving the cursor out hides the brackets, returning to the clean linked view.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Navigating to a linked note
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Click any active link to open the note in a modal — read, edit, or start a review session without
      leaving your current context. Clicking a pending (grey) link opens the{' '}
      <strong>Create note</strong> modal instead.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Ghost notes in the Connections view
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      The <Link href="/docs/connections" underline="hover" color="primary.dark">Connections</Link> graph
      maps all your notes and the links between them. Notes referenced by pending links appear as grey{' '}
      <em>ghost nodes</em> — visible in the graph but not yet written.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Clicking a ghost node opens the <strong>Create note</strong> modal. On submit, the node becomes a
      real note and all pending links to it resolve automatically.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Search matches both <strong>titles</strong> and <strong>content</strong>, so you don't need the exact title.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Use pending links to write first and fill in the destination notes later — they resolve everywhere automatically.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Linking related notes before a review session helps surface connections and strengthens recall.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Links are one-directional, but a note can have unlimited incoming references.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        If you rename a note, links still work — they store the note's ID, not its title.
      </Typography>
    </Box>
  </Box>
);

export default LinkingNotesDoc;

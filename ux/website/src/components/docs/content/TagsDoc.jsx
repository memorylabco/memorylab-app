import React from 'react';
import { Box, Typography, Divider } from '@mui/material';

export const meta = {
  href: '/docs/library/tags',
  section: 'Organize',
  order: 3,
  label: 'Tags',
  description: 'Tags add cross-topic labels to notes, making it easy to filter and group related content across your library.',
};

const TagDiagram = () => (
  <Box sx={{ my: 4, display: 'flex', justifyContent: 'center' }}>
    <svg
      viewBox="0 0 560 140"
      width="100%"
      style={{ maxWidth: 560, display: 'block', margin: '0 auto' }}
      role="img"
      aria-label="Tags applied across two topics and filtered into one view"
    >
      <defs>
        <marker id="arr-tag" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
          <polygon points="0 0, 8 3, 0 6" fill="#757575" />
        </marker>
      </defs>

      {/* Topic A column */}
      <text x="70" y="16" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">Topic A</text>
      <rect x="10" y="22" width="120" height="36" rx="5" fill="#616161" fillOpacity="0.07" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="70" y="36" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#616161">Note: hola</text>
      {/* vocab tag */}
      <rect x="18" y="43" width="42" height="10" rx="3" fill="#fba73b" fillOpacity="0.25" />
      <text x="39" y="51" textAnchor="middle" fontSize="8" fontFamily="Open Sans, sans-serif" fill="#e65100">vocab</text>

      <rect x="10" y="68" width="120" height="36" rx="5" fill="#616161" fillOpacity="0.07" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="70" y="82" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#616161">Note: ser vs estar</text>
      {/* grammar tag */}
      <rect x="18" y="89" width="46" height="10" rx="3" fill="#7b1fa2" fillOpacity="0.20" />
      <text x="41" y="97" textAnchor="middle" fontSize="8" fontFamily="Open Sans, sans-serif" fill="#6a1b9a">grammar</text>

      {/* Topic B column */}
      <text x="280" y="16" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">Topic B</text>
      <rect x="220" y="22" width="120" height="36" rx="5" fill="#616161" fillOpacity="0.07" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="280" y="36" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#616161">Note: ciao</text>
      {/* vocab tag */}
      <rect x="228" y="43" width="42" height="10" rx="3" fill="#fba73b" fillOpacity="0.25" />
      <text x="249" y="51" textAnchor="middle" fontSize="8" fontFamily="Open Sans, sans-serif" fill="#e65100">vocab</text>

      <rect x="220" y="68" width="120" height="36" rx="5" fill="#616161" fillOpacity="0.07" stroke="#9e9e9e" strokeWidth="1.5" />
      <text x="280" y="82" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fill="#616161">Note: il vs la</text>
      <rect x="228" y="89" width="46" height="10" rx="3" fill="#7b1fa2" fillOpacity="0.20" />
      <text x="251" y="97" textAnchor="middle" fontSize="8" fontFamily="Open Sans, sans-serif" fill="#6a1b9a">grammar</text>

      {/* Filter arrows */}
      <line x1="131" y1="40" x2="415" y2="40" stroke="#fba73b" strokeWidth="1.5" strokeDasharray="4 3" markerEnd="url(#arr-tag)" />
      <text x="335" y="34" textAnchor="middle" fontSize="9" fontFamily="Open Sans, sans-serif" fill="#fba73b">filter: vocab</text>

      {/* Filtered result box */}
      <rect x="420" y="22" width="125" height="56" rx="5" fill="#fba73b" fillOpacity="0.10" stroke="#fba73b" strokeWidth="1.5" />
      <text x="482" y="38" textAnchor="middle" fontSize="11" fontFamily="Open Sans, sans-serif" fontWeight="600" fill="#fba73b">vocab notes</text>
      <text x="482" y="54" textAnchor="middle" fontSize="10" fontFamily="Open Sans, sans-serif" fill="#9e9e9e">hola, ciao …</text>
      <text x="482" y="70" textAnchor="middle" fontSize="9" fontFamily="Open Sans, sans-serif" fill="#bdbdbd">across all topics</text>
    </svg>
  </Box>
);

const TagsDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Tags
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Tags are lightweight labels you attach to notes. Unlike Topics — which define where a note
      lives — Tags describe what a note is about. A single note can carry multiple tags, and a
      tag can span any number of Topics.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Creating a tag
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Tags can be created two ways:
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1.5 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>From the tag manager</strong> — open the sidebar and click <strong>Manage Tags</strong>.
        Enter a name and pick an optional colour to identify the tag at a glance.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Inline while editing a note</strong> — type in the tags field of any note input and
        select or create a tag on the fly without leaving the editor.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Applying tags to notes
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Open any note for editing and use the tag field to attach one or more tags. As you type,
      existing tags appear as suggestions; press <strong>Enter</strong> or click a suggestion to
      apply it. There is no limit to how many tags a note can have.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Filtering notes by tag
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Tags cut across Topic boundaries. Clicking a tag anywhere in the app — on a note card or
      in the tag manager — filters your view to show every note carrying that tag, regardless of
      which Topic it belongs to.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      This makes Tags useful for cross-topic themes. For example, a <em>vocab</em> tag applied to
      notes in both a <em>Spanish</em> Topic and an <em>Italian</em> Topic lets you review all
      vocabulary together in one session.
    </Typography>

    <TagDiagram />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Deleting a tag
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      In the tag manager, click the delete icon next to a tag. Deleting a tag removes it from
      all notes that carry it; the notes themselves are unaffected.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Use colours to signal categories at a glance — for example, orange for vocabulary, purple
        for grammar, green for cultural notes.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Keep tag names short and consistent. <em>vocab</em> is easier to scan than{' '}
        <em>vocabulary words</em>.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Avoid duplicating what a Topic already expresses. If all notes in a Topic are about
        Spanish, a <em>spanish</em> tag on every note adds noise rather than signal.
      </Typography>
    </Box>
  </Box>
);

export default TagsDoc;

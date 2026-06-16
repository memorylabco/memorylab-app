import React, { useState } from 'react';
import { Box, Typography, Divider, Link, Button } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import NoteCreator from '@shared/components/deck/NoteCreator';
import InlineNoteInput from '@shared/components/deck/InlineNoteInput';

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

const NoteEditorSimulation = () => {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(null);

  const handleSubmit = async (data) => {
    setSaved(data);
    setOpen(false);
  };

  if (saved) {
    return (
      <Box sx={{ my: 4 }}>
        <Box sx={{ border: '1px solid #e3f2fd', p: 3, m: 1, borderRadius: 2, backgroundColor: '#f8f9fa', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'success.main' }}>
            <CheckCircleOutlineIcon fontSize="small" />
            <Typography variant="subtitle1">Note saved</Typography>
          </Box>
          {saved.title && <Typography variant="body2" color="text.secondary"><strong>{saved.title}</strong></Typography>}
          <Button size="small" variant="outlined" onClick={() => setSaved(null)} sx={{ mt: 1 }}>
            Try again
          </Button>
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ my: 4 }}>
      {open ? (
        <InlineNoteInput
          onSubmit={handleSubmit}
          onCancel={() => setOpen(false)}
          availableTags={[]}
          isSubmitting={false}
        />
      ) : (
        <NoteCreator onTypeSelect={() => setOpen(true)} />
      )}
    </Box>
  );
};

const CreateNoteDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      Create Note
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
      Notes can be created inside a <Link href="/docs/library/deck" underline="hover" color="primary.dark">Deck</Link> or from <strong>All Notes</strong>. Every note is
      automatically a revision note that enters the spaced repetition schedule as soon as it's saved, so
      you'll be prompted to review it at the right time without any extra setup.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
      Click the note creator below to try it out. Note that the co-writer is not available in this simulation.
    </Typography>

    <NoteEditorSimulation />

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Rich formatting
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      The editor renders Markdown shortcuts live as you type.
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <Code>**bold**</Code> or <Code>__bold__</Code>
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <Code>*italic*</Code> or <Code>_italic_</Code>
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <Code># Heading</Code>, <Code>## Heading 2</Code>, <Code>### Heading 3</Code>
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <Code>`inline code`</Code>
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <Code>- item</Code> or <Code>* item</Code> for bullet lists
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <Code>1. item</Code> for ordered lists
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <Code>{'> blockquote'}</Code>
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <Code>---</Code> for a horizontal divider
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Co-writer
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Type <Code>/</Code> at the start of a line or after a space to open the co-writer. Enter a prompt
      and the AI generates content inline at the cursor position.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      The generated text is highlighted and a suggestion bar appears with three options:
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Accept</strong> — keeps the text and removes the highlight
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Reject</strong> — removes the generated text
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Regenerate</strong> — requests a new response without closing the bar
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Linking notes
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Type <Code>[[</Code> anywhere in the editor to search for a note and insert a link. Links are
      clickable and always show the linked note's current title. You can also insert a pending link for a
      note that doesn't exist yet. See the{' '}
      <Link href="/docs/linking-notes" underline="hover" color="primary.dark">Linking Notes</Link>{' '}
      page for the full workflow.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Press <Code>Ctrl+S</Code> / <Code>Cmd+S</Code> or <Code>Ctrl+Enter</Code> / <Code>Cmd+Enter</Code>{' '}
        to save without reaching for the mouse.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Note content is required before saving — the title is optional.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <Code>/</Code> only triggers the co-writer at the start of a line or after a space — it passes
        through normally mid-word.
      </Typography>
    </Box>
  </Box>
);

export default CreateNoteDoc;

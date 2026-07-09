import React, { useState } from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { Box, Typography, Button } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import theme from '../../theme';
import NoteCreator from '@shared/components/deck/NoteCreator';
import InlineNoteInput from '@shared/components/deck/InlineNoteInput';

const CreateNoteSimulationInner = () => {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(null);

  const handleSubmit = async (data) => {
    setSaved(data);
    setOpen(false);
  };

  if (saved) {
    return (
      <Box sx={{ my: 4 }}>
        <Box sx={{ border: '1px solid #e3f2fd', p: 3, m: 1, borderRadius: 2, bgcolor: '#f8f9fa', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'success.main' }}>
            <CheckCircleOutlineIcon fontSize="small" />
            <Typography variant="subtitle1">Note saved</Typography>
          </Box>
          {saved.title && <Typography variant="body2" color="text.secondary"><strong>{saved.title}</strong></Typography>}
          <Typography variant="body2" color="text.secondary">{saved.content}</Typography>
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

const CreateNoteSimulation = () => (
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <CreateNoteSimulationInner />
  </ThemeProvider>
);

export default CreateNoteSimulation;

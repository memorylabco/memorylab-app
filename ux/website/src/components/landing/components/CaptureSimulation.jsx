import React, { useState } from 'react';
import { Box } from '@mui/material';
import CaptureCore from '@shared/capture/CaptureCore';
import RevisionNoteEditor from '@shared/components/modals/RevisionNoteEditor';
import CloseIcon from '@mui/icons-material/Close';
import {
  IconButton,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent
} from '@mui/material';

/**
 * CaptureSimulation - Demo version using CaptureCore for landing page
 * Provides mock hooks for CaptureCore to work with demo data
 */
const CaptureSimulation = ({
  sampleNotes = [],
  onAddNote,
  onUpdateNote,
  onDeleteNote
}) => {
  // Modal state for simulation
  const [modalOpen, setModalOpen] = useState(false);
  const [modalConfig, setModalConfig] = useState(null);

  // Mock openNoteModal function for simulation
  const openNoteModal = ({ title = "Edit Note & Exercises", note = {}, onSubmit }) => {
    setModalConfig({ title, note, onSubmit });
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setTimeout(() => setModalConfig(null), 300);
  };

  // Handle modal submit - calls the onSubmit callback from CaptureCore
  const handleModalSubmit = async (data) => {
    if (modalConfig?.onSubmit) {
      await modalConfig.onSubmit(data);
    }
    closeModal();
  };

  // No-op notification function for simulation (notifications hidden)
  const showNotification = () => { };

  // Computed data for CaptureCore
  const notes = sampleNotes.filter(note => !note.isArchived);
  const archivedNotes = sampleNotes.filter(note => note.isArchived);

  // Handler for creating/updating notes
  const handleUpsertNote = async (noteData) => {
    if (noteData.id) {
      if (onUpdateNote) {
        onUpdateNote(noteData.id, noteData);
      }
    } else {
      if (onAddNote) {
        onAddNote(noteData);
      }
    }
    return noteData;
  };

  // Handler for patching notes (archive, move, etc.)
  const handlePatchNote = async (noteId, updates) => {
    if (onUpdateNote) {
      onUpdateNote(noteId, updates);
    }
    return { id: noteId, ...updates };
  };

  // Handler for deleting notes
  const handleDeleteNote = async (noteId) => {
    if (onDeleteNote) {
      onDeleteNote(noteId);
    }
    return { id: noteId };
  };

  // Handler for creating tags (no-op in simulation)
  const handleCreateTag = async (tagName) => {
    return { name: tagName, color: '#FBA73B' };
  };

  // Ref for the simulation container to use as Dialog container
  const simulationRef = React.useRef(null);

  return (
    <Box
      ref={simulationRef}
      sx={{
        width: '100%',
        height: '800px',
        position: 'relative',
        backgroundColor: '#f8f9fa',
        paddingY: 1,
        overflow: 'hidden'
      }}>
      <CaptureCore
        notes={notes}
        archivedNotes={archivedNotes}
        tags={[]}
        topics={[]}
        isLoading={false}
        onUpsertNote={handleUpsertNote}
        onPatchNote={handlePatchNote}
        onDeleteNote={handleDeleteNote}
        onCreateTag={handleCreateTag}
        showNotification={showNotification}
        openNoteModal={openNoteModal}
        onManageTags={() => { }}
        openInlineEditor={false}
        disableEdit={false}

      />

      {/* Mock modal for simulation - uses RevisionNoteEditor with contained Dialog */}
      {modalOpen && modalConfig && (
        <Dialog
          open={modalOpen}
          onClose={closeModal}
          maxWidth="md"
          fullWidth
          container={simulationRef.current}
          disablePortal
          sx={{
            position: 'absolute',
            zIndex: 1300,
            '& .MuiDialog-container': {
              position: 'absolute',
              height: '100%',
              width: '100%',
            },
            '& .MuiBackdrop-root': {
              position: 'absolute',
            }
          }}
          PaperProps={{
            sx: {
              position: 'relative',
              backgroundColor: '#f8f9fa',
              borderRadius: '20px',
              paddingY: 2,
              boxShadow: '0 12px 20px rgba(0, 0, 0, 0.2)',
              textAlign: 'left', // Override center alignment from landing page container
            }
          }}
        >
          {/* Close button */}
          <IconButton
            onClick={closeModal}
            sx={{
              position: 'absolute',
              right: 16,
              top: 16,
              color: 'text.secondary',
              '&:hover': {
                color: 'text.primary',
              }
            }}
          >
            <CloseIcon />
          </IconButton>

          <DialogTitle>
            <Typography component="div" variant="h2" sx={{ color: 'text.primary', paddingX: 2, textAlign: 'left' }}>
              {modalConfig.title}
            </Typography>
          </DialogTitle>
          <DialogContent sx={{ padding: 0 }}>
            <Box sx={{
              position: 'relative',
              width: '100%',
              borderRadius: '20px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              p: 1
            }}>
              <RevisionNoteEditor
                initialContent={modalConfig.note}
                initialTab="quicknote"
                availableTags={[]}
                onCreateTag={() => { }}
                onSubmit={handleModalSubmit}
                isSubmitting={false}

              />
            </Box>
          </DialogContent>
        </Dialog>
      )}
    </Box>
  );
};

export default CaptureSimulation;

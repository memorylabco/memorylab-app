import React, { useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  IconButton,
  Typography
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import FlashCard from '../../../revision/FlashCard';

/**
 * FlashcardPreviewModal Component
 * 
 * A modal that shows a preview of a flashcard using the same FlashCard component
 * used in the revision system.
 * 
 * @param {Object} props
 * @param {boolean} props.open - Whether the modal is open
 * @param {Function} props.onClose - Function to close the modal
 * @param {Object} props.flashcardData - The flashcard data to preview
 */
const FlashcardPreviewModal = ({
  open = false,
  onClose,
  flashcardData = {}
}) => {
  const [isRevealed, setIsRevealed] = useState(false);

  // Reset revealed state when modal opens
  React.useEffect(() => {
    if (open) {
      setIsRevealed(false);
    }
  }, [open]);

  const handleRevealToggle = () => {
    setIsRevealed(!isRevealed);
  };

  // Create a mock note object that FlashCard expects
  const previewNote = {
    id: 'preview',
    title: flashcardData.front || 'Front content',
    content: flashcardData.back || 'Back content',
    flashcard: {
      front: flashcardData.front || 'Front content',
      back: flashcardData.back || 'Back content',
      hint: flashcardData.hint || ''
    }
  };

  const handleClose = () => {
    setIsRevealed(false);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="md"
      fullWidth
      PaperProps={{
        sx: {
          borderRadius: 2,
          maxHeight: '90vh'
        }
      }}
    >
      <DialogTitle sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        pb: 1,
        position: 'relative'
      }}>
        <Typography variant="h3" component="div">
          Flashcard Preview
        </Typography>
        <IconButton
          onClick={handleClose}
          size="small"
          sx={{
            position: 'absolute',
            right: 8,
            top: 8,
            color: 'grey.500',
            '&:hover': {
              backgroundColor: 'grey.100',
              color: 'grey.700'
            }
          }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ pt: 0, pb: 3 }}>
        <FlashCard
          note={previewNote}
          isRevealed={isRevealed}
          onRevealToggle={handleRevealToggle}
        />
      </DialogContent>
    </Dialog>
  );
};

export default FlashcardPreviewModal;
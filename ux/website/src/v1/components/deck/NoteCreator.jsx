import React from 'react';
import { Box, Button } from '@mui/material';

const NoteCreator = ({
  onTypeSelect
}) => {
  // Handle add button click - directly open note editor
  const handleAddClick = () => {
    if (onTypeSelect) {
      onTypeSelect('note');
    }
  };

  return (
    <Box
      sx={{
        border: '1px solid #e3f2fd',
        padding: 2,
        margin: 1,
        borderRadius: 2,
        backgroundColor: '#f8f9fa',
        transition: 'border-color 0.2s',
        cursor: 'pointer',
        '&:hover': {
          borderColor: 'primary.main',
        }
      }}
      onClick={handleAddClick}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Button
          variant="text"
          size="small"
          sx={{
            textTransform: 'none',
            fontWeight: 600,
            fontSize: '1rem',
            color: 'primary.light',
            pointerEvents: 'none',
            py: 0,
            minHeight: 'auto'
          }}
        >
          Add a new note...
        </Button>
      </Box>
    </Box>
  );
};

export default NoteCreator;

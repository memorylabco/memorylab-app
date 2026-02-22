import React, { useState, useEffect } from 'react';
import { Box } from '@mui/material';
import RevisionCore from '@shared/components/revision/RevisionCore';

const RevisionSimulation = ({ sampleNotes = [], onSubmitRevision }) => {
  const [sessionKey, setSessionKey] = useState(0);
  const [completedRevisions, setCompletedRevisions] = useState([]);

  // Initialize currentRevisionList with due notes immediately
  const [currentRevisionList, setCurrentRevisionList] = useState(() => {
    if (sampleNotes.length > 0) {
      return sampleNotes.filter(note => {
        if (!note.reviewData?.nextReviewDate) return false;
        return new Date(note.reviewData.nextReviewDate) <= new Date();
      });
    }
    return [];
  });

  // Initialize current revision list when sampleNotes change or session resets
  useEffect(() => {
    if (sampleNotes.length > 0) {
      // Filter notes that are due for review 
      const dueNotes = sampleNotes.filter(note => {
        if (!note.reviewData?.nextReviewDate) return false;
        const isDue = new Date(note.reviewData.nextReviewDate) <= new Date();
        return isDue;
      });
      setCurrentRevisionList(dueNotes);
      setCompletedRevisions([]); // Reset completed revisions for new session
    }
  }, [sampleNotes, sessionKey]);

  // When session is complete (all notes revised), update global notes
  useEffect(() => {
    if (currentRevisionList.length === 0 && completedRevisions.length > 0) {
      // Session complete - update all global notes at once
      setTimeout(() => {
        completedRevisions.forEach(({ noteId, response }) => {
          if (onSubmitRevision) {
            onSubmitRevision(noteId, response);
          }
        });
        // Clear completed revisions after updating global state
        setCompletedRevisions([]);
      }, 1000); // Small delay for better UX
    }
  }, [currentRevisionList.length, completedRevisions, onSubmitRevision]);

  // Handler for submitting review feedback
  const handleSubmitReview = async (noteId, response) => {
    // Calculate next review date based on response
    const daysUntilNextReview = response === 'Easy' ? 3 : 1;
    const nextReviewDate = new Date(Date.now() + daysUntilNextReview * 24 * 60 * 60 * 1000).toISOString();

    // Store the completed revision but don't update global notes yet
    setCompletedRevisions(prev => [...prev, { noteId, response }]);

    // Remove the completed note from current revision list (for session UI)
    setCurrentRevisionList(prev => prev.filter(note => note.id !== noteId));

    return {
      nextReviewDate,
      xpEarned: 5 // Show some XP earned
    };
  };

  // Handler for updating notes (no-op in simulation)
  const handleUpdateNote = async (noteId, updates) => {
    return { id: noteId, ...updates };
  };

  // Handler for creating tags (no-op in simulation)
  const handleCreateTag = async (tagName) => {
    return { name: tagName, color: '#FBA73B' };
  };

  // Handler for refetching due notes
  const handleRefetch = async () => {
    return currentRevisionList;
  };

  const handleStartOver = async () => {
    // "Review More" - start a new session with any remaining due notes
    setSessionKey(prev => prev + 1);
  };



  return (
    <Box sx={{
      width: '100%',
      height: '700px',
      backgroundColor: '#f5f5f5',
      position: 'relative',
      overflow: 'hidden'
    }}>
      <RevisionCore
        key={sessionKey}
        revisionNotes={currentRevisionList}
        tags={[]}
        isLoading={false}
        error={null}
        onSubmitReview={handleSubmitReview}
        onUpdateNote={handleUpdateNote}
        onCreateTag={handleCreateTag}
        onRefetch={handleRefetch}
        onStartOver={handleStartOver}

        containerSx={{
          height: '600px',
          padding: '16px 12px 2px 12px',
          margin: 0,
          maxWidth: '100%'
        }}
        showXp={true}
      />
    </Box>
  );
};

export default RevisionSimulation;
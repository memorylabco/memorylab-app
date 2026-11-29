import React, { useState, useEffect, useLayoutEffect, useMemo } from 'react';
import { Box, Alert } from '@mui/material';
import { keyframes } from '@mui/material/styles';
import RevisionCard from './RevisionCard';
import FlashCard from './FlashCard';
import ClozeCard from './ClozeCard';
import RevisionHeader from './RevisionHeader';
import FeedbackPanel from './FeedbackPanel';
import RevisionStartScreen from './RevisionStartScreen';
import RevisionAllCaughtUpScreen from './RevisionAllCaughtUpScreen';
import RevisionSessionCompleteScreen from './RevisionSessionCompleteScreen';
import { useNotification } from '../components/notification/NotificationContext';
import { AlreadyReviewedError } from '../offlineDb/errors';
import { byDueDate, calculateReviewData } from '@memorylab/core';

const formatIntervalLabel = (days) => {
  if (days == null) return '';
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${Math.round(days / 365)}y`;
};

// Duration of the swipe-out transition before advancing to the next card.
const SWIPE_ANIMATION_MS = 220;

// Plays once whenever a new card mounts (see key={currentNote.id} below),
// so the next card fades in instead of popping in abruptly.
const cardFadeIn = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`;
const CARD_FADE_IN_MS = 150;

/**
 * Platform-agnostic Revision Core Component
 *
 * @param {Object} props
 * @param {Array} props.revisionNotes - Notes for this revision session
 * @param {Array} props.tags - Available tags
 * @param {boolean} props.isLoading - Initial data loading state from parent
 * @param {string} props.error - Error message if data fetch failed
 * @param {function} props.onSubmitReview - Handler for submitting review feedback (noteId, response) => Promise
 * @param {function} props.onUpdateNote - Handler for updating notes (noteId, updates) => Promise
 * @param {function} props.onCreateTag - Handler for creating new tags (tagName) => Promise
 * @param {function} props.onRefetch - Optional handler to refetch due notes
 * @param {function} props.openEncodePanel - Optional function to open encode panel (assistant feature)
 * @param {function} props.onStartOver - Optional custom handler for starting over
 * @param {Object} props.containerSx - Container styling overrides
 * @param {Array} props.topics - Available topics (for deck→topic label lookup in filter UI)
 * @param {Array} props.decks - Available decks (for filter tree UI; note.topicId references a deck after migration)
 * @param {Array} props.archivedDecks - Archived decks; their notes leave a session that has not reached them
 * @param {function} props.onError - Error handler
 * @param {Object} props.settings - User settings (e.g. hardIntervalMultiplier), used to preview the next review interval on the Easy/Hard buttons
 * @param {boolean} props.showIntervalPreview - Whether to show the "next review in Xd"
 *   preview on the Easy/Hard buttons. Default true. Pass false for a session that
 *   never persists reviewData (e.g. an off-schedule practice session) - the preview
 *   would otherwise promise a reschedule that won't actually happen.
 */
const UNCATEGORIZED_KEY = '__uncategorized__';

const RevisionCore = ({
  revisionNotes = [],
  tags = [],
  topics = [],
  decks = [],
  archivedDecks = [],
  isLoading = false,
  error = null,
  onSubmitReview,
  onUpdateNote,
  onCreateTag,
  sessionLimit = 0,
  openEncodePanel,
  openGraphPanel,
  onStartOver,
  containerSx = {},
  onError = (error) => console.error(error),
  onSuccess = () => { },

  enterToSubmit = false,
  onNoteLinkClick,
  openNoteModal,
  settings = {},
  showIntervalPreview = true,
}) => {
  const { showNotification } = useNotification();

  // Internal loading states for mutations
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUpdatingNote, setIsUpdatingNote] = useState(false);

  // Handle assistant button click - open encode panel with note attached
  const handleAssistant = openEncodePanel ? (note) => {
    openEncodePanel(note);
  } : undefined;

  // Handle connections button click - open graph panel focused on this note
  const handleGraph = openGraphPanel ? (note) => {
    openGraphPanel(note?.id || null);
  } : undefined;

  const [sessionStarted, setSessionStarted] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedNotes, setCompletedNotes] = useState(0);
  const [sessionNotes, setSessionNotes] = useState([]);
  const [sessionInitialized, setSessionInitialized] = useState(false);
  const [currentExercise, setCurrentExercise] = useState('revision');
  const [showFeedbackPanel, setShowFeedbackPanel] = useState(false);
  const [isRevealed, setIsRevealed] = useState(false);
  // 'easy' | 'hard' | null — drives the swipe-out transition on the current card
  const [exitDirection, setExitDirection] = useState(null);

  // Deck filter selection: null = all decks, Set<string> = specific deck IDs
  // note.topicId now references a deck ID (after migration from topic-based to deck-based)
  const [selectedDeckIds, setSelectedDeckIds] = useState(null);

  // Distinct deck keys present among due notes
  const deckKeysInNotes = useMemo(() => {
    const keys = new Set();
    revisionNotes.forEach(n => keys.add(n.topicId ?? UNCATEGORIZED_KEY));
    return keys;
  }, [revisionNotes]);

  const isAllSelected = (current) =>
    current.size === deckKeysInNotes.size && [...deckKeysInNotes].every(k => current.has(k));

  const handleDeckToggle = (deckId) => {
    setSelectedDeckIds(prev => {
      const current = prev === null ? new Set(deckKeysInNotes) : new Set(prev);
      if (current.has(deckId)) current.delete(deckId);
      else current.add(deckId);
      return isAllSelected(current) ? null : current;
    });
  };

  const handleTopicDeckToggle = (deckIds, select) => {
    setSelectedDeckIds(prev => {
      const current = prev === null ? new Set(deckKeysInNotes) : new Set(prev);
      deckIds.forEach(id => select ? current.add(id) : current.delete(id));
      return isAllSelected(current) ? null : current;
    });
  };

  const handleSelectAll = () => setSelectedDeckIds(null);
  const handleDeselectAll = () => setSelectedDeckIds(new Set());

  // Use provided MUI components


  // Sync external note updates (e.g. from agent tool) into the live session.
  // Runs only after the session is initialized so it doesn't interfere with seeding.
  useEffect(() => {
    if (!sessionInitialized) return;
    setSessionNotes(prev => prev.map(sessionNote => {
      const updated = revisionNotes.find(n => n.id === sessionNote.id);
      return updated ?? sessionNote;
    }));
  }, [revisionNotes, sessionInitialized]);

  // A card being answered stays, so the advance after its swipe lands on the next card.
  const archivedDeckKey = archivedDecks.map((deck) => deck.id).sort().join(',');
  useEffect(() => {
    if (!archivedDeckKey) return;
    const paused = new Set(archivedDeckKey.split(','));
    setSessionNotes(prev => {
      const kept = prev.filter((note, index) =>
        index < currentIndex || (index === currentIndex && isSubmitting) || !paused.has(note.topicId));
      return kept.length === prev.length ? prev : kept;
    });
  }, [archivedDeckKey]);

  // Initialize session once when user starts the session
  useEffect(() => {
    if (!sessionInitialized && !isLoading && sessionStarted) {
      if (revisionNotes.length > 0) {
        const filtered = selectedDeckIds === null
          ? revisionNotes
          : revisionNotes.filter(n => selectedDeckIds.has(n.topicId ?? UNCATEGORIZED_KEY));
        const sorted = [...filtered].sort(byDueDate);
        setSessionNotes(sessionLimit > 0 ? sorted.slice(0, sessionLimit) : sorted);
        setSessionInitialized(true);
      } else {
        // Only set initialized to true if we're sure there are no notes
        setSessionInitialized(true);
      }
    }
  }, [revisionNotes, sessionInitialized, isLoading, sessionStarted, selectedDeckIds]);
  const currentNote = sessionNotes[currentIndex];
  const isCompleted = sessionInitialized && currentIndex >= sessionNotes.length && sessionNotes.length > 0;

  // Preview the next review interval for each response so it can be shown
  // directly on the Easy/Hard buttons (no separate confirmation screen needed).
  // Suppressed when showIntervalPreview is false (e.g. a practice session, which
  // never actually reschedules the note) so the buttons don't promise a schedule
  // change that won't happen.
  const intervalPreview = useMemo(() => {
    if (!currentNote || !showIntervalPreview) return { easy: null, hard: null };
    return {
      easy: calculateReviewData(currentNote.reviewData, 'Easy', settings.hardIntervalMultiplier).interval,
      hard: calculateReviewData(currentNote.reviewData, 'Hard', settings.hardIntervalMultiplier).interval,
    };
  }, [currentNote, settings.hardIntervalMultiplier, showIntervalPreview]);


  // Determine exercise type based on note data
  const getExerciseType = (note) => {
    if (note && note.flashcard && (note.flashcard.front || note.flashcard.back)) {
      return 'flashcard';
    }
    if (note && note.cloze && note.cloze.text) {
      return 'cloze';
    }
    return 'revision';
  };

  // Set exercise type when note changes and reset flashcard state.
  // useLayoutEffect runs before the browser paints, preventing a visible
  // flicker on the first card when the type differs from the 'revision' default.
  useLayoutEffect(() => {
    if (currentNote) {
      const exerciseType = getExerciseType(currentNote);
      setCurrentExercise(exerciseType);

      // Reset flashcard reveal state when moving to a new card
      setIsRevealed(false);
      setShowFeedbackPanel(exerciseType === 'revision');
    }
  }, [currentNote?.id]);

  // Reset feedback panel visibility and revealed state when switching exercise types
  useEffect(() => {
    if (currentExercise === 'revision') {
      setShowFeedbackPanel(true);
      setIsRevealed(false);
    } else if (currentExercise === 'flashcard') {
      setShowFeedbackPanel(false);
      setIsRevealed(false);
    } else if (currentExercise === 'cloze') {
      setShowFeedbackPanel(false);
      setIsRevealed(false);
    }
  }, [currentExercise]);

  // Handle flashcard reveal toggle
  const handleRevealToggle = () => {
    const newRevealed = !isRevealed;
    setIsRevealed(newRevealed);
    setShowFeedbackPanel(newRevealed);
  };

  const handleExerciseChange = (exerciseType) => {
    setCurrentExercise(exerciseType);
  };

  // Unified modal handler for all exercise types
  const handleEdit = (initialTab = 'quicknote') => {
    if (!currentNote || !onUpdateNote) return;

    openNoteModal({
      title: "Edit Note & Exercises",
      note: currentNote,
      initialTab: initialTab,
      onSubmit: async (submitData) => {
        setIsUpdatingNote(true);
        try {
          await onUpdateNote(currentNote.id, {
            title: submitData.title,
            content: submitData.content,
            tags: submitData.tags,
            flashcard: submitData.flashcard,
            cloze: submitData.cloze
          });

          // Update the current note in session
          const updatedSessionNotes = [...sessionNotes];
          updatedSessionNotes[currentIndex] = {
            ...currentNote,
            title: submitData.title,
            content: submitData.content,
            tags: submitData.tags,
            flashcard: submitData.flashcard,
            cloze: submitData.cloze
          };
          setSessionNotes(updatedSessionNotes);

          showNotification('Note updated');
          onSuccess();
        } catch (error) {
          console.error('Failed to update note:', error);
          showNotification('Failed to update note', 'error');
          onError('Failed to update note: ' + error.message);
        } finally {
          setIsUpdatingNote(false);
        }
      }
    });
  };

  const handleFeedback = async (difficulty) => {
    if (!onSubmitReview) return;

    setIsSubmitting(true);
    try {
      // Use the current note's ID
      const noteId = currentNote.id;

      // Convert difficulty to ReviewResponse enum expected by API
      const response = difficulty === 'easy' ? 'Easy' : 'Hard';

      await onSubmitReview(noteId, response);

      // The next interval is already shown on the Easy/Hard button that was
      // clicked, so play a quick swipe-out transition, then advance.
      setExitDirection(difficulty);
      setTimeout(() => {
        setCompletedNotes(prev => prev + 1);
        setCurrentIndex(prev => prev + 1);
        setExitDirection(null);
        setIsSubmitting(false);
      }, SWIPE_ANIMATION_MS);
    } catch (error) {
      if (error instanceof AlreadyReviewedError) {
        // Not counted as completed — this device's review was skipped, not recorded.
        showNotification('This note was already reviewed on another device. Your data may be out of sync.', 'error');
        setExitDirection(difficulty);
        setTimeout(() => {
          setCurrentIndex(prev => prev + 1);
          setExitDirection(null);
          setIsSubmitting(false);
        }, SWIPE_ANIMATION_MS);
      } else {
        console.error('Error submitting feedback:', error);
        onError(error);
        setIsSubmitting(false);
      }
    }
  };

  const handleStartOver = async () => {
    // Reset session state — the session init effect re-seeds sessionNotes
    // from the live revisionNotes query when the user clicks Start.
    setCurrentIndex(0);
    setCompletedNotes(0);
    setSessionNotes([]);
    setSessionInitialized(false);
    setSessionStarted(false);
    setSelectedDeckIds(null);

    if (onStartOver) {
      await onStartOver();
    }
  };

  const renderContent = () => {
    if (error) {
      return (
        <Box sx={{ flex: 1, padding: 3, width: '100%', ...containerSx }}>
          <Alert severity="error" sx={{ maxWidth: 600, margin: '0 auto' }}>
            {typeof error === 'string' ? error : 'Error loading revision notes. Please try again.'}
          </Alert>
        </Box>
      );
    }

    // Check for session completion first (when user finished all notes in a session)
    if (isCompleted) {
      return (
        <RevisionSessionCompleteScreen
          completedNotes={completedNotes}
          onStartOver={handleStartOver}
          containerSx={containerSx}
        />
      );
    }

    // Show "all caught up" if no notes are available initially (before starting any session)
    if (!isLoading && revisionNotes.length === 0 && !sessionStarted) {
      return (
        <RevisionAllCaughtUpScreen
          containerSx={containerSx}
        />
      );
    }

    // Show start screen if session hasn't been started yet and we have notes
    if (!sessionStarted && !isLoading && revisionNotes.length > 0) {
      return (
        <RevisionStartScreen
          revisionNotes={revisionNotes}
          topics={topics}
          decks={decks}
          selectedDeckIds={selectedDeckIds}
          sessionLimit={sessionLimit}
          onDeckToggle={handleDeckToggle}
          onTopicDeckToggle={handleTopicDeckToggle}
          onSelectAll={handleSelectAll}
          onDeselectAll={handleDeselectAll}
          onStartSession={() => setSessionStarted(true)}
        />
      );
    }

    // Show "all caught up" if session notes are empty after initialization (fallback)
    if (sessionNotes.length === 0 && sessionInitialized && !isLoading) {
      return (
        <RevisionAllCaughtUpScreen
          containerSx={containerSx}
        />
      );
    }

    return (
      <Box sx={{ flex: 1, padding: 3, width: '100%', ...containerSx }}>
        {currentNote && (
          <RevisionHeader
            completedNotes={completedNotes}
            totalNotes={sessionNotes.length}
            title={
              currentExercise === 'flashcard' ? (isRevealed ? 'Answer' : 'Question')
                : currentExercise === 'cloze' ? 'Fill the blanks'
                : 'Review This Note'
            }
            currentExercise={currentExercise}
            onExerciseChange={handleExerciseChange}
            hasFlashcard={currentNote && currentNote.flashcard && currentNote.flashcard.front && currentNote.flashcard.back}
            hasCloze={currentNote && currentNote.cloze && currentNote.cloze.text}
            onEditNote={() => handleEdit(currentExercise === 'flashcard' ? 'flashcard' : currentExercise === 'cloze' ? 'cloze' : 'quicknote')}
            onCreateFlashcard={() => handleEdit('flashcard')}
            onCreateCloze={() => handleEdit('cloze')}
          />
        )}
        {currentNote && (
          <Box
            key={currentNote.id}
            sx={{
              position: 'relative',
              maxWidth: 600,
              margin: '0 auto',
              borderRadius: 2,
              animation: `${cardFadeIn} ${CARD_FADE_IN_MS}ms ease-in`,
              transform: exitDirection === 'easy'
                ? 'translateX(60px) rotate(4deg)'
                : exitDirection === 'hard'
                  ? 'translateX(-60px) rotate(-4deg)'
                  : 'translateX(0) rotate(0deg)',
              opacity: exitDirection ? 0 : 1,
              boxShadow: exitDirection === 'easy'
                ? '0 0 0 6px rgba(102, 187, 106, 0.45)'
                : exitDirection === 'hard'
                  ? '0 0 0 6px rgba(239, 68, 68, 0.45)'
                  : 'none',
              transition: exitDirection
                ? `transform ${SWIPE_ANIMATION_MS}ms ease-out, opacity ${SWIPE_ANIMATION_MS}ms ease-out, box-shadow ${SWIPE_ANIMATION_MS}ms ease-out`
                : 'none',
            }}
          >
            {currentExercise === 'revision' ? (
              <RevisionCard
                note={currentNote}
                onEditNote={() => handleEdit('quicknote')}
                onAssistant={handleAssistant ? () => handleAssistant(currentNote) : undefined}
                onGraph={handleGraph ? () => handleGraph(currentNote) : undefined}
                onNoteLinkClick={onNoteLinkClick}
              />
            ) : currentExercise === 'flashcard' ? (
              <FlashCard
                note={currentNote}
                isRevealed={isRevealed}
                onRevealToggle={handleRevealToggle}
                onEditFlashcard={() => handleEdit('flashcard')}
                onAssistant={handleAssistant ? () => handleAssistant(currentNote) : undefined}
                onGraph={handleGraph ? () => handleGraph(currentNote) : undefined}
              />
            ) : currentExercise === 'cloze' ? (
              <ClozeCard
                note={currentNote}
                isRevealed={isRevealed}
                onRevealToggle={handleRevealToggle}
                onEditCloze={() => handleEdit('cloze')}
                onAssistant={handleAssistant ? () => handleAssistant(currentNote) : undefined}
                onGraph={handleGraph ? () => handleGraph(currentNote) : undefined}
              />
            ) : null}

            {/* Colored tint over the card surface itself. The wrapper has no
                padding/border, so the card's own vertical margin collapses
                through it and the card sits flush with the wrapper's edges —
                hence inset: 0 rather than trying to match the margin value. */}
            <Box sx={{
              position: 'absolute',
              inset: 0,
              zIndex: 1,
              borderRadius: 2,
              pointerEvents: 'none',
              backgroundColor: exitDirection === 'easy'
                ? 'rgba(102, 187, 106, 0.35)'
                : exitDirection === 'hard'
                  ? 'rgba(239, 68, 68, 0.35)'
                  : 'transparent',
              transition: exitDirection ? `background-color ${SWIPE_ANIMATION_MS}ms ease-out` : 'none',
            }} />
          </Box>
        )}

        {currentNote && showFeedbackPanel && (
          <FeedbackPanel
            onFeedback={handleFeedback}
            isSubmitting={isSubmitting}
            easyLabel={formatIntervalLabel(intervalPreview.easy)}
            hardLabel={formatIntervalLabel(intervalPreview.hard)}
          />
        )}
      </Box>
    );
  };

  return renderContent();
};

export default RevisionCore;
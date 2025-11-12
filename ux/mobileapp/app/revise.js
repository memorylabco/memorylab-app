import React, { useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import RevisionHeader from '../components/revision/RevisionHeader';
import RevisionCard from '../components/revision/RevisionCard';
import FlashCard from '../components/revision/FlashCard';
import ClozeCard from '../components/revision/ClozeCard';
import FeedbackPanel from '../components/revision/FeedbackPanel';

// Mock data for testing - mix of regular notes, flashcards, and cloze cards
const MOCK_NOTES = [
  {
    id: '1',
    title: 'React Hooks',
    content: 'Hooks are functions that let you use state and other React features without writing a class component. Common hooks include useState, useEffect, and useContext.'
  },
  {
    id: '2',
    title: 'JavaScript Promise States',
    content: 'pending, fulfilled, rejected',
    flashcard: {
      front: 'What are the three states of a JavaScript Promise?',
      back: 'Pending, Fulfilled, and Rejected',
      hint: 'Think about the lifecycle of an async operation'
    }
  },
  {
    id: '3',
    title: 'React Component Lifecycle',
    content: 'lifecycle cloze',
    cloze: {
      title: 'React Component Lifecycle',
      text: 'In React, components go through three main phases: {{mounting}}, {{updating}}, and {{unmounting}}. The {{useEffect}} hook allows you to perform side effects in function components.'
    }
  },
  {
    id: '4',
    title: 'HTTP Status Codes',
    content: '200, 404, 500',
    flashcard: {
      front: 'What HTTP status code represents "Not Found"?',
      back: '404',
      hint: 'It\'s the most famous error code'
    }
  },
  {
    id: '5',
    title: 'JavaScript Array Methods',
    content: 'array methods cloze',
    cloze: {
      title: 'Common Array Methods',
      text: 'The {{map}} method creates a new array by transforming each element. The {{filter}} method creates a new array with elements that pass a test. The {{reduce}} method reduces an array to a single value.'
    }
  }
];

export default function ReviseScreen() {
  const theme = useTheme();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedNotes, setCompletedNotes] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRevealed, setIsRevealed] = useState(false);
  const [currentExercise, setCurrentExercise] = useState('revision');

  const totalNotes = MOCK_NOTES.length;
  const currentNote = MOCK_NOTES[currentIndex];
  const progress = (completedNotes / totalNotes) * 100;

  // Check what exercise types are available for current note
  const hasFlashcard = currentNote?.flashcard &&
    (currentNote.flashcard.front || currentNote.flashcard.back);
  const hasCloze = currentNote?.cloze && currentNote.cloze.text;

  // Automatically select exercise type based on what's available
  React.useEffect(() => {
    if (currentExercise === 'flashcard' && !hasFlashcard) {
      setCurrentExercise('revision');
    } else if (currentExercise === 'cloze' && !hasCloze) {
      setCurrentExercise('revision');
    }
  }, [currentNote, hasFlashcard, hasCloze, currentExercise]);

  const handleFeedback = async (feedback) => {
    console.log('Feedback:', feedback, 'for note:', currentNote.id);

    setIsSubmitting(true);

    // Simulate API call
    setTimeout(() => {
      setCompletedNotes(completedNotes + 1);

      // Move to next note
      if (currentIndex < totalNotes - 1) {
        setCurrentIndex(currentIndex + 1);
        setIsRevealed(false); // Reset reveal state for next card
        setCurrentExercise('revision'); // Reset to revision mode for next card
      }

      setIsSubmitting(false);
    }, 500);
  };

  const handleEditNote = () => {
    console.log('Edit note:', currentNote.id);
    // TODO: Open edit modal
  };

  const handleEditFlashcard = () => {
    console.log('Edit flashcard:', currentNote.id);
    // TODO: Open flashcard edit modal
  };

  const handleEditCloze = () => {
    console.log('Edit cloze:', currentNote.id);
    // TODO: Open cloze edit modal
  };

  const handleRevealToggle = () => {
    setIsRevealed(!isRevealed);
  };

  const handleExerciseChange = (exerciseType) => {
    setCurrentExercise(exerciseType);
    setIsRevealed(false); // Reset reveal state when switching exercises
  };

  const handleCreateFlashcard = () => {
    console.log('Create flashcard for note:', currentNote.id);
    // TODO: Open flashcard creation modal
  };

  const handleCreateCloze = () => {
    console.log('Create cloze for note:', currentNote.id);
    // TODO: Open cloze creation modal
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header with progress and exercise selector */}
        <RevisionHeader
          completedNotes={completedNotes}
          totalNotes={totalNotes}
          progress={progress}
          currentExercise={currentExercise}
          onExerciseChange={handleExerciseChange}
          hasFlashcard={hasFlashcard}
          hasCloze={hasCloze}
          onCreateFlashcard={handleCreateFlashcard}
          onCreateCloze={handleCreateCloze}
        />

        {/* Current card - based on selected exercise type */}
        {currentNote && currentExercise === 'flashcard' && hasFlashcard ? (
          <FlashCard
            note={currentNote}
            isRevealed={isRevealed}
            onRevealToggle={handleRevealToggle}
            onEditFlashcard={handleEditFlashcard}
          />
        ) : currentNote && currentExercise === 'cloze' && hasCloze ? (
          <ClozeCard
            note={currentNote}
            isRevealed={isRevealed}
            onRevealToggle={handleRevealToggle}
            onEditCloze={handleEditCloze}
          />
        ) : currentNote ? (
          <RevisionCard
            note={currentNote}
            onEditNote={handleEditNote}
          />
        ) : null}

        {/* Feedback buttons */}
        {currentNote && (
          <FeedbackPanel
            onFeedback={handleFeedback}
            isSubmitting={isSubmitting}
          />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
});

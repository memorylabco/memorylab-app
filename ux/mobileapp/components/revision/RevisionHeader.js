import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import Card from '../Card';

/**
 * RevisionHeader Component
 *
 * Displays session progress with note count, progress bar, and exercise type selector
 *
 * @param {Object} props
 * @param {number} props.completedNotes - Number of completed notes
 * @param {number} props.totalNotes - Total number of notes in session
 * @param {number} props.progress - Progress percentage (0-100)
 * @param {string} props.currentExercise - Currently active exercise type ('revision' | 'flashcard' | 'cloze')
 * @param {Function} props.onExerciseChange - Callback when exercise type changes
 * @param {boolean} props.hasFlashcard - Whether current note has flashcard data
 * @param {boolean} props.hasCloze - Whether current note has cloze data
 * @param {Function} props.onCreateFlashcard - Callback when flashcard button clicked but no flashcard exists
 * @param {Function} props.onCreateCloze - Callback when cloze button clicked but no cloze exists
 */
const RevisionHeader = ({
  completedNotes = 0,
  totalNotes = 0,
  progress = 0,
  currentExercise = 'revision',
  onExerciseChange,
  hasFlashcard = false,
  hasCloze = false,
  onCreateFlashcard,
  onCreateCloze
}) => {
  const theme = useTheme();

  const handleExercisePress = (exerciseType) => {
    switch (exerciseType) {
      case 'revision':
        onExerciseChange?.('revision');
        break;
      case 'flashcard':
        if (hasFlashcard) {
          onExerciseChange?.('flashcard');
        } else {
          onCreateFlashcard?.();
        }
        break;
      case 'cloze':
        if (hasCloze) {
          onExerciseChange?.('cloze');
        } else {
          onCreateCloze?.();
        }
        break;
      default:
        break;
    }
  };

  const getButtonStyle = (exerciseType, isAvailable) => {
    const isSelected = currentExercise === exerciseType;
    return [
      styles.exerciseButton,
      isSelected && [styles.exerciseButtonSelected, { backgroundColor: 'rgba(251, 167, 59, 0.1)' }],
      !isAvailable && styles.exerciseButtonDisabled
    ];
  };

  const getTextStyle = (exerciseType, isAvailable) => {
    const isSelected = currentExercise === exerciseType;
    return [
      styles.exerciseButtonText,
      isSelected && [styles.exerciseButtonTextSelected, { color: theme.colors.primary }],
      !isAvailable && styles.exerciseButtonTextDisabled
    ];
  };

  return (
    <Card style={styles.card}>
      {/* Progress Info */}
      <View style={styles.progressInfo}>
        <Text style={[styles.progressText, { color: theme.colors.textSecondary }]}>
          {completedNotes} / {totalNotes}
        </Text>

        {/* Progress Bar */}
        <View style={[styles.progressBarContainer, { backgroundColor: theme.colors.cardBorder }]}>
          <View
            style={[
              styles.progressBarFill,
              {
                width: `${progress}%`,
                backgroundColor: theme.colors.primary
              }
            ]}
          />
        </View>

        <Text style={[styles.progressText, { color: theme.colors.textSecondary }]}>
          {Math.round(progress)}%
        </Text>
      </View>

      {/* Exercise Type Selector */}
      <View style={styles.exerciseToolbar}>
        {/* Revision Button */}
        <Pressable
          style={({ pressed }) => [
            ...getButtonStyle('revision', true),
            pressed && styles.exerciseButtonPressed
          ]}
          onPress={() => handleExercisePress('revision')}
        >
          <Text style={getTextStyle('revision', true)}>
            Revision
          </Text>
        </Pressable>

        {/* Flashcard Button */}
        <Pressable
          style={({ pressed }) => [
            ...getButtonStyle('flashcard', hasFlashcard),
            pressed && hasFlashcard && styles.exerciseButtonPressed
          ]}
          onPress={() => handleExercisePress('flashcard')}
        >
          <Text style={getTextStyle('flashcard', hasFlashcard)}>
            Flashcard
          </Text>
        </Pressable>

        {/* Cloze Button */}
        <Pressable
          style={({ pressed }) => [
            ...getButtonStyle('cloze', hasCloze),
            pressed && hasCloze && styles.exerciseButtonPressed
          ]}
          onPress={() => handleExercisePress('cloze')}
        >
          <Text style={getTextStyle('cloze', hasCloze)}>
            Cloze
          </Text>
        </Pressable>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: 16,
  },
  progressInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  progressText: {
    fontSize: 14,
    fontFamily: 'Open Sans',
  },
  progressBarContainer: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  exerciseToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  exerciseButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 4,
    backgroundColor: 'transparent',
  },
  exerciseButtonSelected: {
    // backgroundColor set dynamically with theme color
  },
  exerciseButtonPressed: {
    opacity: 0.7,
  },
  exerciseButtonDisabled: {
    opacity: 0.38,
  },
  exerciseButtonText: {
    fontSize: 14,
    fontWeight: '400',
    color: '#333',
    fontFamily: 'Open Sans',
  },
  exerciseButtonTextSelected: {
    fontWeight: '600',
    // color set dynamically with theme color
  },
  exerciseButtonTextDisabled: {
    color: 'rgba(0, 0, 0, 0.38)',
  },
});

export default RevisionHeader;

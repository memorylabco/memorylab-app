import { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Animated } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import Card from '../Card';

/**
 * FlashCard Component
 *
 * A flashcard component with flip functionality to reveal the answer
 *
 * @param {Object} props
 * @param {Object} props.note - Note object with flashcard data (front, back, hint)
 * @param {boolean} props.isRevealed - Whether the answer is currently revealed
 * @param {Function} props.onRevealToggle - Callback to toggle reveal state
 * @param {Function} props.onEditFlashcard - Optional callback when edit button is clicked
 */
const FlashCard = ({
  note,
  isRevealed = false,
  onRevealToggle,
  onEditFlashcard
}) => {
  const theme = useTheme();
  const [showHint, setShowHint] = useState(false);

  // Get flashcard data or fallback
  const flashcardData = note.flashcard || {};
  const frontContent = flashcardData.front || note.title || 'No front content';
  const backContent = flashcardData.back || note.content || 'No back content';
  const hintContent = flashcardData.hint || '';

  const handleFlip = () => {
    if (onRevealToggle) {
      onRevealToggle();
    }
  };

  const handleHintToggle = () => {
    setShowHint(!showHint);
  };

  if (!note) return null;

  return (
    <View style={styles.container}>
      <Card style={styles.card}>
        {/* Header */}
        <View style={[styles.cardHeader, { borderBottomColor: theme.colors.cardBorder }]}>
          <Text style={[styles.headerText, { color: theme.colors.textSecondary }]}>
            {isRevealed ? 'Answer' : 'Question'}
          </Text>

          {/* Edit Button */}
          {onEditFlashcard && (
            <Pressable
              style={({ pressed }) => [
                styles.editButton,
                pressed && styles.editButtonPressed
              ]}
              onPress={onEditFlashcard}
            >
              <MaterialCommunityIcons
                name="pencil"
                size={18}
                color={theme.colors.textSecondary}
              />
            </Pressable>
          )}
        </View>

        {/* Content */}
        <View style={styles.cardContent}>
          <Text style={[styles.content, { color: theme.colors.text }]}>
            {isRevealed ? backContent : frontContent}
          </Text>

          {/* Action Buttons */}
          <View style={styles.actionButtons}>
            {/* Hint Button - only show on front */}
            {!isRevealed && hintContent && (
              <Pressable
                style={({ pressed }) => [
                  styles.hintButton,
                  pressed && styles.hintButtonPressed
                ]}
                onPress={handleHintToggle}
              >
                <MaterialCommunityIcons
                  name="lightbulb-outline"
                  size={16}
                  color={theme.colors.textSecondary}
                />
                <Text style={[styles.hintButtonText, { color: theme.colors.textSecondary }]}>
                  {showHint ? 'Hide Hint' : 'Show Hint'}
                </Text>
              </Pressable>
            )}

            {/* Reveal/Try Again Button */}
            <Pressable
              style={({ pressed }) => [
                styles.revealButton,
                pressed && styles.revealButtonPressed
              ]}
              onPress={handleFlip}
            >
              <MaterialCommunityIcons
                name={isRevealed ? 'flip-to-front' : 'flip-to-back'}
                size={16}
                color={theme.colors.primary}
              />
              <Text style={[styles.revealButtonText, { color: theme.colors.primary }]}>
                {isRevealed ? 'Try Again' : 'Reveal Answer'}
              </Text>
            </Pressable>
          </View>

          {/* Hint Content */}
          {!isRevealed && hintContent && showHint && (
            <View style={[styles.hintContainer, { borderColor: theme.colors.cardBorder }]}>
              <Text style={[styles.hintText, { color: theme.colors.textSecondary }]}>
                {hintContent}
              </Text>
            </View>
          )}
        </View>
      </Card>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  card: {
    padding: 0,
    minHeight: 300,
    overflow: 'hidden',
  },
  cardHeader: {
    position: 'relative',
    padding: 16,
    borderBottomWidth: 1,
    alignItems: 'center',
  },
  headerText: {
    fontSize: 14,
    fontFamily: 'Open Sans',
  },
  editButton: {
    position: 'absolute',
    right: 8,
    top: '50%',
    transform: [{ translateY: -12 }],
    padding: 8,
    borderRadius: 20,
  },
  editButtonPressed: {
    backgroundColor: 'rgba(0, 0, 0, 0.04)',
  },
  cardContent: {
    padding: 24,
    minHeight: 200,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    fontSize: 18,
    lineHeight: 28,
    textAlign: 'center',
    marginBottom: 24,
    fontFamily: 'Open Sans',
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  hintButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 4,
  },
  hintButtonPressed: {
    backgroundColor: 'rgba(0, 0, 0, 0.04)',
  },
  hintButtonText: {
    fontSize: 14,
    fontFamily: 'Open Sans',
  },
  revealButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 4,
  },
  revealButtonPressed: {
    backgroundColor: 'rgba(0, 0, 0, 0.04)',
  },
  revealButtonText: {
    fontSize: 14,
    fontWeight: '600',
    fontFamily: 'Open Sans',
  },
  hintContainer: {
    width: '100%',
    padding: 16,
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 8,
  },
  hintText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Open Sans',
  },
});

export default FlashCard;

import { View, Text, StyleSheet, Pressable } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import Card from '../Card';

/**
 * ClozeCard Component
 *
 * Displays cloze deletion exercises where users recall missing words
 * Blanks are shown as grey boxes and revealed as highlighted text
 *
 * @param {Object} props
 * @param {Object} props.note - Note object with cloze data (title, text with {{answer}} format)
 * @param {boolean} props.isRevealed - Whether answers are currently revealed
 * @param {Function} props.onRevealToggle - Callback to toggle answer visibility
 * @param {Function} props.onEditCloze - Optional callback when edit button is clicked
 */
const ClozeCard = ({
  note,
  isRevealed = false,
  onRevealToggle,
  onEditCloze
}) => {
  const theme = useTheme();

  if (!note || !note.cloze) {
    return null;
  }

  const { title, text } = note.cloze;

  // Process cloze content to render blanks or answers
  const renderClozeContent = () => {
    if (!text) return [];

    // Split text by cloze pattern {{answer}}
    const clozeRegex = /(\{\{[^}]+\}\})/g;
    const parts = text.split(clozeRegex);

    return parts.map((part, index) => {
      // Check if this part is a cloze blank
      const match = part.match(/\{\{([^}]+)\}\}/);

      if (match) {
        const answer = match[1];

        if (isRevealed) {
          // Show answer highlighted in green
          return (
            <Text
              key={index}
              style={[styles.answer, { backgroundColor: 'rgba(46, 125, 50, 0.1)' }]}
            >
              {answer}
            </Text>
          );
        } else {
          // Show blank with width based on answer length
          const wordLength = answer.trim().length;
          const blankWidth = Math.max(20, Math.min(100, wordLength * 9));

          return (
            <View
              key={index}
              style={[styles.blank, { width: blankWidth }]}
            />
          );
        }
      }

      // Regular text
      return <Text key={index} style={styles.textPart}>{part}</Text>;
    });
  };

  return (
    <Card style={styles.card}>
      {/* Header */}
      <View style={[styles.cardHeader, { borderBottomColor: theme.colors.cardBorder }]}>
        <Text style={[styles.headerText, { color: theme.colors.textSecondary }]}>
          Recall the missing words
        </Text>

        {/* Edit Button */}
        {onEditCloze && (
          <Pressable
            style={({ pressed }) => [
              styles.editButton,
              pressed && styles.editButtonPressed
            ]}
            onPress={onEditCloze}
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
        {/* Title */}
        {title && (
          <Text style={[styles.title, { color: theme.colors.primary }]}>
            {title}
          </Text>
        )}

        {/* Cloze Text with Blanks/Answers */}
        <View style={styles.clozeTextContainer}>
          <Text style={[styles.clozeText, { color: theme.colors.text }]}>
            {renderClozeContent()}
          </Text>
        </View>

        {/* Reveal/Try Again Button */}
        <View style={styles.actionButtons}>
          <Pressable
            style={({ pressed }) => [
              styles.revealButton,
              pressed && styles.revealButtonPressed
            ]}
            onPress={onRevealToggle}
          >
            <MaterialCommunityIcons
              name={isRevealed ? 'refresh' : 'eye'}
              size={16}
              color={theme.colors.primary}
            />
            <Text style={[styles.revealButtonText, { color: theme.colors.primary }]}>
              {isRevealed ? 'Try Again' : 'Reveal Answers'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: 16,
    overflow: 'hidden',
    padding: 0,
    minHeight: 300,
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
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 16,
    textAlign: 'center',
    fontFamily: 'Open Sans',
  },
  clozeTextContainer: {
    marginBottom: 40,
  },
  clozeText: {
    fontSize: 16,
    lineHeight: 28,
    textAlign: 'center',
    fontFamily: 'Open Sans',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  textPart: {
    fontSize: 16,
    lineHeight: 28,
    fontFamily: 'Open Sans',
  },
  blank: {
    height: 20,
    backgroundColor: '#999',
    borderRadius: 2,
    marginHorizontal: 2,
    marginVertical: 4,
  },
  answer: {
    color: '#2e7d32',
    fontWeight: '600',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 3,
    fontFamily: 'Open Sans',
  },
  actionButtons: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 20,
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
});

export default ClozeCard;

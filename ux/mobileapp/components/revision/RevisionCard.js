import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import Card from '../Card';

/**
 * RevisionCard Component
 *
 * Displays a note for revision with title and content
 *
 * @param {Object} props
 * @param {Object} props.note - Note object with id, title, content
 * @param {Function} props.onEditNote - Optional callback when edit button is clicked
 */
const RevisionCard = ({
  note,
  onEditNote
}) => {
  const theme = useTheme();

  if (!note) return null;

  return (
    <Card style={styles.card}>
      {/* Header */}
      <View style={[styles.cardHeader, { borderBottomColor: theme.colors.cardBorder }]}>
        <Text style={[styles.headerText, { color: theme.colors.textSecondary }]}>
          Review This Note
        </Text>

        {/* Edit Button */}
        {onEditNote && (
          <Pressable
            style={({ pressed }) => [
              styles.editButton,
              pressed && styles.editButtonPressed
            ]}
            onPress={onEditNote}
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
      <ScrollView
        style={styles.cardContent}
        contentContainerStyle={styles.cardContentContainer}
      >
        <Text style={[styles.title, { color: theme.colors.primary }]}>
          {note.title}
        </Text>

        <Text style={[styles.content, { color: theme.colors.text }]}>
          {note.content}
        </Text>
      </ScrollView>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: 16,
    overflow: 'hidden',
    padding: 0,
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
    maxHeight: 400,
  },
  cardContentContainer: {
    padding: 24,
    alignItems: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 16,
    textAlign: 'center',
    fontFamily: 'Open Sans',
  },
  content: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    fontFamily: 'Open Sans',
  },
});

export default RevisionCard;

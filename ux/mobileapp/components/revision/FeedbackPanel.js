import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import Card from '../Card';

/**
 * FeedbackPanel Component
 *
 * Displays Easy/Hard feedback buttons for spaced repetition
 *
 * @param {Object} props
 * @param {Function} props.onFeedback - Callback function when feedback is submitted (receives 'easy' or 'hard')
 * @param {boolean} props.isSubmitting - Whether feedback is being submitted
 */
const FeedbackPanel = ({
  onFeedback,
  isSubmitting = false
}) => {
  const theme = useTheme();

  return (
    <Card style={styles.card}>
      <Text style={[styles.questionText, { color: theme.colors.textSecondary }]}>
        How did you go?
      </Text>

      <View style={styles.buttonContainer}>
        {/* Easy Button */}
        <Pressable
          style={({ pressed }) => [
            styles.button,
            styles.easyButton,
            pressed && styles.easyButtonPressed,
            isSubmitting && styles.buttonDisabled
          ]}
          onPress={() => onFeedback('easy')}
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <MaterialCommunityIcons name="thumb-up" size={20} color="#fff" />
              <Text style={styles.buttonText}>Easy</Text>
            </>
          )}
        </Pressable>

        {/* Hard Button */}
        <Pressable
          style={({ pressed }) => [
            styles.button,
            styles.hardButton,
            pressed && styles.hardButtonPressed,
            isSubmitting && styles.buttonDisabled
          ]}
          onPress={() => onFeedback('hard')}
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <MaterialCommunityIcons name="thumb-down" size={20} color="#fff" />
              <Text style={styles.buttonText}>Hard</Text>
            </>
          )}
        </Pressable>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: 16,
  },
  questionText: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 16,
    fontFamily: 'Open Sans',
  },
  buttonContainer: {
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'center',
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 100,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 24,
    gap: 8,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    fontFamily: 'Open Sans',
  },
  easyButton: {
    backgroundColor: '#66bb6a',
  },
  easyButtonPressed: {
    backgroundColor: '#4caf50',
  },
  hardButton: {
    backgroundColor: '#ff7043',
  },
  hardButtonPressed: {
    backgroundColor: '#ff5722',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});

export default FeedbackPanel;

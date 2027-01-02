import type { StartedQuiz } from '@memorylab/agent/quiz';
import { useRouter } from 'expo-router';
import { Keyboard, StyleSheet, View } from 'react-native';

import { useAiConnectivity } from '@/ai/useAi';
import { PillButton } from '@/capture/parts';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';
import { quizOn } from './quizOn';

/** A quiz Study AI opened that isn't finished, in the conversation that asked for it, which its result goes in. */
export function QuizLeft({ quiz, threadId }: { quiz: StartedQuiz; threadId: string }) {
  const colors = useColors();
  const router = useRouter();
  const ai = useAiConnectivity();
  const offline = ai === 'offline';
  return (
    <View
      accessibilityLabel={`Quiz on ${quiz.title}, not finished`}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <Text style={[styles.label, { color: colors.secondary }]}>Quiz · not finished</Text>
      <Text style={[styles.title, { color: colors.ink }]}>{quiz.title}</Text>
      <PillButton
        label="Open quiz"
        variant="outline"
        disabled={offline || ai === 'off'}
        onPress={() => {
          Keyboard.dismiss();
          router.push(quizOn(quiz.scope, threadId));
        }}
        style={styles.open}
      />
      {offline && <Text style={[styles.reason, { color: colors.secondary }]}>The quiz needs a connection.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
    padding: 16,
    borderWidth: 1,
    borderRadius: 20,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 18,
    lineHeight: 24,
  },
  open: {
    alignSelf: 'flex-start',
  },
  reason: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
});

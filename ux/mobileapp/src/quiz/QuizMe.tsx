import type { QuizScope } from '@memorylab/agent/quiz';
import { useRouter } from 'expo-router';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AiOff } from '@/ai/AiOff';
import { useAiConnectivity } from '@/ai/useAi';
import { QuizIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { Button } from '@/decks/ui';
import { fonts, useColors } from '@/theme';
import { quizOn } from './quizOn';

/** Opens a quiz on the scope, or says why it can't while offline or with AI off. */
export function QuizMe({ scope, style }: { scope: QuizScope; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const router = useRouter();
  const ai = useAiConnectivity();
  const offline = ai === 'offline';
  const disabled = offline || ai === 'off';
  return (
    <View style={styles.quizMe}>
      <Button
        label="Quiz me"
        variant="outline"
        icon={<QuizIcon color={disabled ? colors.secondary : colors.ink} />}
        disabled={disabled}
        onPress={() => router.push(quizOn(scope))}
        style={style}
      />
      {ai === 'off' && <AiOff style={styles.off}>AI is off, so there are no quizzes.</AiOff>}
      {offline && <Text style={[styles.reason, { color: colors.secondary }]}>Quiz me needs a connection.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  quizMe: {
    gap: 6,
  },
  off: {
    justifyContent: 'center',
  },
  reason: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
});

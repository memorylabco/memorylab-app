import type { QuizScope } from '@memorylab/agent/quiz';
import { useRouter } from 'expo-router';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useConnectivity } from '@/capture/useConnectivity';
import { Text } from '@/components/Text';
import { Button } from '@/decks/ui';
import { fonts, useColors } from '@/theme';
import { quizOn } from './quizOn';

/** Opens a quiz on the scope, or says why it can't while offline. */
export function QuizMe({ scope, style }: { scope: QuizScope; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const router = useRouter();
  const offline = useConnectivity() === 'offline';
  return (
    <View style={styles.quizMe}>
      <Button
        label="Quiz me"
        variant="outline"
        icon={<QuizIcon color={offline ? colors.secondary : colors.ink} />}
        disabled={offline}
        onPress={() => router.push(quizOn(scope))}
        style={style}
      />
      {offline && <Text style={[styles.reason, { color: colors.secondary }]}>Quiz me needs a connection.</Text>}
    </View>
  );
}

function QuizIcon({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 5h16v11H10l-5 4v-4H4z" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  quizMe: {
    gap: 6,
  },
  reason: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
});

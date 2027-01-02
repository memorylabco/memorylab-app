import { answerAi } from '@memorylab/storage';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { barText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

/** One line on what AI being off stops here, and a button that turns it on. `inBar` keeps large text small enough for a bar. */
export function AiOff({ children, inBar = false, style }: { children: string; inBar?: boolean; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const write = useWrite();
  const size = inBar ? barText : undefined;
  return (
    <View style={[styles.off, style]}>
      <Text {...size} style={[styles.text, { color: colors.ink }]}>
        {children}
      </Text>
      <Pressable
        accessibilityRole="button"
        hitSlop={{ left: 8, right: 8 }}
        onPress={() => write((db, userId) => answerAi(db, userId, true))}
        style={styles.button}
      >
        <Text {...size} style={[styles.label, { color: colors.link }]}>
          Turn on AI
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  off: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 },
  text: { flexShrink: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  button: { minHeight: 44, justifyContent: 'center' },
  label: { fontFamily: fonts.bodyBold, fontSize: 13, lineHeight: 18 },
});

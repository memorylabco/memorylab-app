import { StyleSheet, View } from 'react-native';

import { PillButton } from '@/capture/parts';
import { stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

type Props = {
  archived: boolean;
  /** Where the note went, once it was restored here, or that it couldn't be. */
  said: string | null;
  onRestore(): void;
};

/** Says the open note is archived, with a way to bring it back, and then where it went. */
export function ArchivedNotice({ archived, said, onRestore }: Props) {
  const colors = useColors();
  const large = useLargeText();
  if (!archived && !said) return null;
  return (
    <View style={[styles.notice, large && stacked, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <View style={[styles.lines, !large && styles.grow]}>
        {archived && (
          <Text style={[styles.text, { color: colors.ink }]}>
            This note is archived. It won’t come up for revision until it’s restored.
          </Text>
        )}
        {said && (
          <Text accessibilityRole="alert" style={[styles.text, { color: colors.ink }]}>
            {said}
          </Text>
        )}
      </View>
      {archived && <PillButton label="Restore" variant="outline" onPress={onRestore} />}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
  },
  lines: {
    gap: 6,
  },
  grow: {
    flex: 1,
  },
  text: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
});

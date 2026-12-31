import { StyleSheet, TextInput } from 'react-native';

import { largestScale } from '@/components/Text';
import { fonts, useColors } from '@/theme';

type Props = {
  value: string;
  onChangeText(title: string): void;
  /** Called on Return, which puts no line break in the title. */
  onNext(): void;
};

/** A note's title, on as many lines as it needs. */
export function TitleField({ value, onChangeText, onNext }: Props) {
  const colors = useColors();
  return (
    <TextInput
      accessibilityLabel="Title"
      placeholder="Title"
      placeholderTextColor={colors.secondary}
      multiline
      scrollEnabled={false}
      submitBehavior="submit"
      returnKeyType="next"
      value={value}
      onChangeText={(text) => onChangeText(text.replace(/\r\n|[\r\n\u2028\u2029]/g, ' '))}
      onSubmitEditing={onNext}
      maxFontSizeMultiplier={largestScale(styles.title)}
      style={[styles.title, { color: colors.ink }]}
    />
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    padding: 0,
    textAlignVertical: 'top',
    includeFontPadding: false,
  },
});

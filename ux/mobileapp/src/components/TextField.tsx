import { StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { largestScale } from './Text';

export function TextField({ style, ...props }: Omit<TextInputProps, 'multiline'>) {
  return (
    <TextInput
      // Without a paragraph style of its own, iOS draws the placeholder with the line height of a recycled field.
      lineBreakModeIOS="tail"
      maxFontSizeMultiplier={largestScale(style)}
      {...props}
      style={[styles.field, style]}
    />
  );
}

const styles = StyleSheet.create({
  field: {
    paddingVertical: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
});

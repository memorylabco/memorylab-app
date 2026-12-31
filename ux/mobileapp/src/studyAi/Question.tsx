import { StyleSheet, TextInput, View } from 'react-native';

import { DictateButton, PillButton } from '@/capture/parts';
import type { Dictation } from '@/capture/useDictation';
import { barText } from '@/components/largeText';
import { largestScale, Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';
import type { Asked } from './useStudyAi';

type Props = {
  question: Asked;
  answer: string;
  onChange(answer: string): void;
  /** Dictates into the answer. */
  dictation: Dictation;
  disabled: boolean;
  onAnswer(): void;
};

/** What Study AI stopped to ask, with a field for the answer. */
export function Question({ question, answer, onChange, dictation, disabled, onAnswer }: Props) {
  const colors = useColors();
  return (
    <View style={[styles.question, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {question.value.map((asked, index) => (
        <Text key={index} style={[styles.asked, { color: colors.ink }]}>
          {asked.question}
        </Text>
      ))}
      <TextInput
        accessibilityLabel="Your answer"
        placeholder="Your answer"
        placeholderTextColor={colors.secondary}
        maxFontSizeMultiplier={largestScale(styles.field)}
        multiline
        value={answer}
        onChangeText={onChange}
        style={[styles.field, { color: colors.ink, backgroundColor: colors.background, borderColor: colors.border }]}
      />
      <View style={styles.actions}>
        <DictateButton dictation={dictation} />
        <PillButton {...barText} label="Answer" disabled={disabled || !answer.trim()} onPress={onAnswer} style={styles.send} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  question: {
    marginTop: 14,
    gap: 10,
    padding: 14,
    borderWidth: 1,
    borderRadius: 16,
  },
  asked: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
    lineHeight: 22,
  },
  field: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 11,
    fontFamily: fonts.body,
    fontSize: 15,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  send: {
    marginLeft: 'auto',
  },
});

import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { appendWords } from '@/capture/draft';
import { DictateButton, PillButton } from '@/capture/parts';
import type { Dictation } from '@/capture/useDictation';
import { barText } from '@/components/largeText';
import { largestScale, Text } from '@/components/Text';
import { Report } from '@/report/Report';
import { fonts, useColors } from '@/theme';
import { answerPlace } from '@/writing/keptWriting';
import { useKeepWriting, useWritingLeft } from '@/writing/useKeptWriting';
import { stopKey, type Asked } from './useStudyAi';

type Props = {
  threadId: string;
  question: Asked;
  /** What the person said that led to the question. */
  message: string | undefined;
  /** The screen's dictation, for the field that takes what it hears. */
  dictateInto(field: (heard: string) => void): Dictation;
  disabled: boolean;
  /** Called as a report opens over the conversation. */
  beforeReport(): void;
  onAnswer(answer: string): void;
};

/** What Study AI stopped to ask, with a field for the answer, which is kept with its question until that is answered. */
export function Question({ threadId, question, message, dictateInto, disabled, beforeReport, onAnswer }: Props) {
  const colors = useColors();
  const place = answerPlace(threadId, stopKey(question));
  const left = useWritingLeft<{ answer: string }>(place);
  const [answer, setAnswer] = useState(left?.answer ?? '');
  useKeepWriting(place, answer.trim() ? { answer } : null);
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
        onChangeText={setAnswer}
        style={[styles.field, { color: colors.ink, backgroundColor: colors.background, borderColor: colors.border }]}
      />
      <View style={styles.actions}>
        <DictateButton dictation={dictateInto((heard) => setAnswer((current) => appendWords(current, heard)))} />
        <Report
          reported={() => ({ kind: 'question', text: question.value.map((asked) => asked.question).join('\n\n'), message })}
          name="Report question"
          beforeOpen={beforeReport}
          quiet
          style={styles.report}
        />
        <PillButton {...barText} label="Answer" disabled={disabled || !answer.trim()} onPress={() => onAnswer(answer)} style={styles.send} />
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
  report: {
    alignSelf: 'center',
  },
  send: {
    marginLeft: 'auto',
  },
});

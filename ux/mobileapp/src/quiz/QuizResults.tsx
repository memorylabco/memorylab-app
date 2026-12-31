import { quizSummary, type QuizQuestion } from '@memorylab/agent/quiz';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { Button } from '@/decks/ui';
import { fonts, useColors } from '@/theme';
import type { Quiz } from './useQuiz';
import { useReaderFocus } from './useReaderFocus';

type Props = {
  quiz: Quiz;
  questions: QuizQuestion[];
  offline: boolean;
  onAgain(): void;
  onDone(): void;
  /** Shown above the score. */
  children: ReactNode;
};

/** A quiz's end: its score, and each question not answered right as a gap. */
export function QuizResults({ quiz, questions, offline, onAgain, onDone, children }: Props) {
  const colors = useColors();
  const large = useLargeText();
  const { score, line, gaps } = quizSummary(questions, quiz.answers);
  const readerAt = useReaderFocus('results', true);
  return (
    <>
      <ScrollView style={styles.screen} contentContainerStyle={styles.body}>
        {children}
        <View style={styles.head}>
          <Text ref={readerAt} accessibilityRole="header" style={[styles.score, { color: colors.ink }]}>
            {score}
          </Text>
          <Text style={[styles.line, { color: colors.body }]}>{line}</Text>
        </View>
        {gaps.length > 0 && (
          <View accessibilityLabel="Gaps" style={styles.gaps}>
            <Text style={[styles.overline, { color: colors.secondary }]}>Gaps</Text>
            {gaps.map((i) => (
              <View key={i} style={[styles.gap, { borderColor: colors.link, backgroundColor: colors.accentTint }]}>
                <Text style={[styles.tag, { color: colors.link }]}>{questions[i].source.title}</Text>
                <Text style={[styles.question, { color: colors.ink }]}>{questions[i].question}</Text>
                <Text style={[styles.from, { color: colors.secondary }]}>{`Question ${i + 1}`}</Text>
              </View>
            ))}
          </View>
        )}
        {quiz.saveFailed && (
          <Text accessibilityRole="alert" style={[styles.failed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            The quiz couldn’t be saved to Study AI.
          </Text>
        )}
      </ScrollView>
      <View style={[styles.actions, large && styles.stackedActions, { borderColor: colors.border }]}>
        <Button pinned label="Play again" variant="outline" disabled={offline} onPress={onAgain} style={!large && styles.action} />
        <Button pinned label="Done" variant="accent" onPress={onDone} style={!large && styles.action} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  body: {
    gap: 18,
    padding: 20,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  head: {
    gap: 4,
  },
  score: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  line: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  gaps: {
    gap: 10,
  },
  overline: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  gap: {
    gap: 2,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 16,
  },
  tag: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
  },
  question: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
    lineHeight: 21,
  },
  from: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  failed: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
    overflow: 'hidden',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  stackedActions: {
    flexDirection: 'column',
  },
  action: {
    flex: 1,
  },
});

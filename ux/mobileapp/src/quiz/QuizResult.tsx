import { outcomeSaid, outcomesSaid, quizLabel, rightCount, sentence, type QuizRecord } from '@memorylab/agent/quiz';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { PillButton } from '@/capture/parts';
import { useConnectivity } from '@/capture/useConnectivity';
import { Text } from '@/components/Text';
import { Report } from '@/report/Report';
import { fonts, useColors } from '@/theme';
import { outcomeColor } from './outcomeColor';
import { quizOn } from './quizOn';
import { reportedResult } from './reported';

/** A finished quiz in its Study AI conversation. */
export function QuizResult({ record, beforeReport }: { record: QuizRecord; beforeReport(): void }) {
  const colors = useColors();
  const router = useRouter();
  const offline = useConnectivity() === 'offline';
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.result, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.label, { color: colors.secondary }]}>{quizLabel(record)}</Text>
      <Text style={[styles.score, { color: colors.ink }]}>{`${rightCount(record)} of ${record.questions.length} right`}</Text>
      <View accessible accessibilityRole="image" accessibilityLabel={outcomesSaid(record)} style={styles.segments}>
        {record.questions.map((question, i) => (
          <View key={i} style={[styles.segment, { backgroundColor: outcomeColor(colors, question.outcome) }]} />
        ))}
      </View>
      {open && (
        <View accessibilityLabel="Answers" style={styles.answers}>
          {record.questions.map((question, i) => (
            <View key={i} style={styles.answer}>
              <Text style={[styles.question, { color: colors.ink }]}>{question.question}</Text>
              <Text style={[styles.text, { color: outcomeColor(colors, question.outcome) }]}>{outcomeSaid(question)}</Text>
              {question.outcome !== 'right' && (
                <Text style={[styles.text, { color: colors.ink }]}>{`The answer: ${sentence(question.answer)}`}</Text>
              )}
              <Report
                reported={() => reportedResult(question)}
                name={`Report question ${i + 1}`}
                beforeOpen={beforeReport}
                style={styles.report}
              />
            </View>
          ))}
        </View>
      )}
      <View style={styles.actions}>
        <PillButton label={open ? 'Hide answers' : 'Review answers'} variant="outline" onPress={() => setOpen(!open)} />
        <PillButton label="Quiz again" variant="outline" disabled={offline} onPress={() => router.push(quizOn(record.scope))} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  result: {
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
  score: {
    fontFamily: fonts.display,
    fontSize: 22,
  },
  segments: {
    flexDirection: 'row',
    gap: 4,
  },
  segment: {
    flex: 1,
    height: 6,
    borderRadius: 3,
  },
  answers: {
    gap: 12,
  },
  answer: {
    gap: 2,
  },
  question: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  text: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  report: {
    paddingHorizontal: 0,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});

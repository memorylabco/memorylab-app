import { formatOf, pointsOf, sentence, verdict, type AnswerPoint, type QuizAnswer, type QuizQuestion } from '@memorylab/agent/quiz';
import { useEffect, useRef, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';

import { appendWords } from '@/capture/draft';
import { DictateButton, DictationBar, PillButton } from '@/capture/parts';
import { useDictation } from '@/capture/useDictation';
import { barText } from '@/components/largeText';
import { largestScale, Text } from '@/components/Text';
import { Button } from '@/decks/ui';
import { Report } from '@/report/Report';
import { fonts, useColors, type Colors } from '@/theme';
import { reportedQuestion } from './reported';
import type { Quiz } from './useQuiz';
import { useReaderFocus } from './useReaderFocus';

type Props = {
  quiz: Quiz;
  question: QuizQuestion;
  answer: QuizAnswer;
  last: boolean;
  offline: boolean;
  /** Stops listening, while the user is asked something. */
  paused: boolean;
  /** Shown above the question, and scrolls with it. */
  children: ReactNode;
};

/** One question, answered by a choice or in the user's own words, then what Study AI makes of the answer. */
export function QuestionBody({ quiz, question, answer, last, offline, paused, children }: Props) {
  const colors = useColors();
  const format = formatOf(question, quiz.mode, answer);
  const marked = answer.outcome !== undefined;
  const typing = !marked && format === 'typed';
  const takesWords = typing && !offline && !answer.marking && !paused;
  const dictation = useDictation((heard) => quiz.type((typed) => appendWords(typed, heard)));
  const readerAt = useReaderFocus(marked ? 'verdict' : 'question', quiz.index > 0);
  const scroll = useRef<ScrollViewInstance>(null);
  const seen = useRef({ height: 0, mark: null as { y: number; height: number } | null });
  const typingNow = useRef(false);

  // A recognizer still listening would type into a question already answered.
  useEffect(() => {
    if (!takesWords) dictation.stop();
  }, [takesWords]);

  const { hear } = quiz;
  useEffect(() => {
    hear(dictation.heard);
    return () => hear('');
  }, [dictation.heard]);

  // The mark comes below the answer, often out of view: it is shown whole, or from its verdict down.
  const showMark = () => {
    const { height, mark } = seen.current;
    if (mark) scroll.current?.scrollTo({ y: Math.max(0, Math.min(mark.y, mark.y + mark.height + 20 - height)) });
  };

  return (
    <>
      <ScrollView
        ref={scroll}
        style={styles.screen}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onLayout={(event) => {
          seen.current.height = event.nativeEvent.layout.height;
          showMark();
          // The keyboard takes room from the field, which is the last thing here.
          if (typingNow.current) scroll.current?.scrollToEnd();
        }}
      >
        {children}
        <View style={styles.question}>
          <View style={styles.questionTop}>
            <Text
              style={[
                styles.format,
                format === 'typed'
                  ? { color: colors.background, backgroundColor: colors.ink }
                  : { color: colors.onAccentTint, backgroundColor: colors.accentTint },
              ]}
            >
              {format === 'typed'
                ? 'In your own words'
                : answer.choicesShown
                  ? 'Multiple choice · counts as partly right'
                  : 'Multiple choice'}
            </Text>
            <Report
              reported={() => reportedQuestion(question, quiz.mode, answer)}
              name="Report question"
              beforeOpen={dictation.stop}
              style={styles.report}
            />
          </View>
          <Text
            ref={marked ? undefined : readerAt}
            style={[styles.questionText, marked && styles.questionMarked, { color: marked ? colors.body : colors.ink }]}
          >
            {question.question}
          </Text>
        </View>

        {format === 'choices' && (
          <View accessibilityRole="radiogroup" accessibilityLabel="Choices" style={styles.options}>
            {question.options.map((option, i) => (
              <Option
                key={option.text}
                option={option}
                number={i + 1}
                picked={answer.picked === i}
                marked={marked}
                disabled={marked || offline}
                onPress={() => quiz.pick(i)}
              />
            ))}
          </View>
        )}

        {typing && (
          <View style={styles.typed}>
            <Text style={[styles.label, { color: colors.secondary }]}>Your answer</Text>
            <TextInput
              accessibilityLabel="Your answer"
              multiline
              maxFontSizeMultiplier={largestScale(styles.field)}
              editable={!offline && !answer.marking}
              value={answer.typed}
              onChangeText={(text) => quiz.type(() => text)}
              onFocus={() => (typingNow.current = true)}
              onBlur={() => (typingNow.current = false)}
              style={[styles.field, { color: colors.ink, backgroundColor: colors.card, borderColor: colors.strongBorder }]}
            />
            {takesWords && !dictation.listening && (
              <View style={styles.dictate}>
                <DictateButton dictation={dictation} />
              </View>
            )}
            {answer.markFailed && (
              <Text accessibilityRole="alert" style={[styles.failed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
                Study AI couldn’t check your answer. Try again.
              </Text>
            )}
          </View>
        )}

        {marked && (answer.outcome === 'skipped' || answer.as === 'typed') && (
          <View style={[styles.given, { backgroundColor: colors.sunken }]}>
            <Text style={[styles.overline, { color: colors.secondary }]}>
              {answer.outcome === 'skipped' ? 'You skipped this one' : 'Your answer'}
            </Text>
            <Text style={[styles.text, { color: colors.ink }]}>{answer.outcome === 'skipped' ? 'No answer given.' : answer.typed}</Text>
          </View>
        )}

        {marked && (
          <View
            onLayout={(event) => {
              const { y, height } = event.nativeEvent.layout;
              seen.current.mark = { y, height };
              showMark();
            }}
            style={[styles.mark, markLook(colors, answer)]}
          >
            <Text
              ref={readerAt}
              accessibilityLiveRegion="polite"
              style={[styles.verdict, { color: verdictColor(colors, answer), backgroundColor: colors.card }]}
            >
              {verdict(answer)}
            </Text>
            {pointsOf(question, answer).map((point, i) => (
              <Point key={i} point={point} />
            ))}
            <Text style={[styles.source, { color: colors.secondary }]}>From {question.source.title}</Text>
          </View>
        )}
      </ScrollView>

      <DictationBar dictation={typing ? dictation : { ...dictation, listening: false, problem: null }} />
      <View style={[styles.actions, { borderColor: colors.border }]}>
        {marked ? (
          <Button pinned label={last ? 'See results' : 'Next question'} variant="accent" onPress={quiz.next} />
        ) : (
          typing && (
            <Button
              pinned
              label={answer.marking ? 'Checking…' : 'Check answer'}
              variant="accent"
              disabled={!takesWords || dictation.listening || !answer.typed.trim()}
              onPress={quiz.check}
            />
          )
        )}
        <View style={styles.others}>
          {!marked && <PillButton {...barText} label="I don’t know" variant="outline" disabled={offline} onPress={quiz.skip} />}
          {typing && <PillButton {...barText} label="Show choices" variant="suggestion" disabled={offline} onPress={quiz.showChoices} />}
          {marked && answer.as === 'typed' && (answer.outcome === 'partly' || answer.outcome === 'missed') && (
            <PillButton {...barText} label="I was right" variant="plain" onPress={quiz.countAsRight} />
          )}
        </View>
      </View>
    </>
  );
}

function Option({
  option,
  number,
  picked,
  marked,
  disabled,
  onPress,
}: {
  option: QuizQuestion['options'][number];
  number: number;
  picked: boolean;
  marked: boolean;
  disabled: boolean;
  onPress(): void;
}) {
  const colors = useColors();
  const state = !marked ? undefined : option.correct ? 'right' : picked ? 'wrong' : 'other';
  const why = state === 'wrong' && option.why ? sentence(option.why) : undefined;
  const look = {
    right: { box: { borderColor: colors.success, backgroundColor: colors.successTint }, badge: colors.success, onBadge: colors.onSuccess },
    wrong: { box: { borderColor: colors.danger, backgroundColor: colors.dangerTint }, badge: colors.dangerFill, onBadge: colors.onDangerFill },
    other: { box: { borderColor: colors.border, backgroundColor: colors.card, opacity: 0.6 }, badge: colors.chip, onBadge: colors.onChip },
    asked: { box: { borderColor: colors.border, backgroundColor: colors.card }, badge: colors.chip, onBadge: colors.onChip },
  }[state ?? 'asked'];
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={[option.text, state === 'right' && 'the right answer', why].filter(Boolean).join(', ')}
      accessibilityState={{ checked: picked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.option, look.box]}
    >
      <View style={[styles.badge, { backgroundColor: look.badge }]}>
        <Text style={[styles.badgeText, { color: look.onBadge }]}>{state === 'right' ? '✓' : state === 'wrong' ? '✕' : number}</Text>
      </View>
      <View style={styles.optionText}>
        <Text style={[styles.optionLabel, { color: colors.ink }]}>{option.text}</Text>
        {why && <Text style={[styles.why, { color: colors.danger }]}>{why}</Text>}
      </View>
    </Pressable>
  );
}

const ICONS: Record<AnswerPoint['kind'], string> = { got: '✓', missed: '!', wrong: '✕', so: '→', info: '→' };

function Point({ point }: { point: AnswerPoint }) {
  const colors = useColors();
  const color = { got: colors.success, missed: colors.link, wrong: colors.danger, so: colors.body, info: colors.body }[point.kind];
  return (
    <View style={styles.point}>
      <Text accessible={false} importantForAccessibility="no" style={[styles.pointIcon, { color }]}>
        {ICONS[point.kind]}
      </Text>
      <Text style={[styles.text, styles.pointText, { color: colors.ink }]}>
        <Text style={styles.lead}>{point.lead}</Text> {sentence(point.text)}
      </Text>
    </View>
  );
}

const verdictColor = (colors: Colors, { outcome }: QuizAnswer) =>
  outcome === 'right' ? colors.success : outcome === 'partly' ? colors.link : outcome === 'missed' ? colors.danger : colors.body;

function markLook(colors: Colors, { outcome }: QuizAnswer) {
  switch (outcome) {
    case 'right':
      return { backgroundColor: colors.successTint, borderColor: colors.border };
    case 'partly':
      return { backgroundColor: colors.accentTint, borderColor: colors.accentTint };
    case 'missed':
      return { backgroundColor: colors.dangerTint, borderColor: colors.dangerBorder };
    default:
      return { backgroundColor: colors.card, borderColor: colors.border };
  }
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  body: {
    gap: 16,
    padding: 20,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  question: {
    gap: 8,
  },
  questionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  report: {
    marginRight: -16,
  },
  format: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 6,
    overflow: 'hidden',
  },
  questionText: {
    fontFamily: fonts.heading,
    fontSize: 22,
    lineHeight: 30,
    letterSpacing: -0.3,
  },
  questionMarked: {
    fontSize: 18,
    lineHeight: 25,
  },
  options: {
    gap: 8,
  },
  option: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderRadius: 14,
  },
  badge: {
    minWidth: 28,
    minHeight: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
  optionText: {
    flex: 1,
    gap: 2,
  },
  optionLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
    lineHeight: 21,
  },
  why: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
  typed: {
    gap: 8,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  field: {
    minHeight: 96,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    fontFamily: fonts.body,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  dictate: {
    alignItems: 'flex-start',
  },
  failed: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
    overflow: 'hidden',
  },
  given: {
    gap: 4,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
  },
  overline: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  text: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  mark: {
    gap: 12,
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderRadius: 18,
  },
  verdict: {
    alignSelf: 'flex-start',
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 15,
    overflow: 'hidden',
  },
  point: {
    flexDirection: 'row',
    gap: 8,
  },
  pointIcon: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    lineHeight: 22,
  },
  pointText: {
    flex: 1,
  },
  lead: {
    fontFamily: fonts.bodyBold,
  },
  source: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  actions: {
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  others: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
});

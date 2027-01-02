import { QUIZ_MODES, quizProgress, type QuizAnswer, type QuizMaterial, type QuizMode, type QuizScope } from '@memorylab/agent/quiz';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AiOff } from '@/ai/AiOff';
import { useAiConnectivity } from '@/ai/useAi';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { goBack } from '@/components/goBack';
import { CloseIcon } from '@/components/icons';
import { useKeyboardLift } from '@/components/keyboardLift';
import { barText } from '@/components/largeText';
import { Notices } from '@/components/Notices';
import { Text } from '@/components/Text';
import { Button } from '@/decks/ui';
import { useUserId } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { covered } from './covered';
import { outcomeColor } from './outcomeColor';
import { QuestionBody } from './QuestionBody';
import { QuizResults } from './QuizResults';
import { scopeOf } from './quizOn';
import { useQuiz } from './useQuiz';

/** A quiz over the screen it was opened from. */
export function QuizScreen() {
  const params = useLocalSearchParams<{ scope?: string; thread?: string }>();
  const [scope] = useState(() => scopeOf(params.scope));
  const [round, setRound] = useState(0);
  // Playing again is a quiz the conversation didn't ask for.
  return <Round key={round} scope={scope} threadId={round === 0 ? params.thread : undefined} onAgain={() => setRound(round + 1)} />;
}

type RoundProps = { scope: QuizScope | undefined; threadId: string | undefined; onAgain(): void };

function Round({ scope, threadId, onAgain }: RoundProps) {
  const userId = useUserId();
  // Undefined until it is read, as a note's open form can take a moment to give its text.
  const [material, setMaterial] = useState<QuizMaterial | null | undefined>(scope ? undefined : null);
  useEffect(() => {
    let stopped = false;
    if (scope) void covered(userId, scope).then((read) => !stopped && setMaterial(read));
    return () => {
      stopped = true;
    };
  }, []);
  const onPage = scope?.kind === 'page';
  if (material === null) return <NothingToQuizOn onPage={onPage} />;
  return material ? <Quiz scope={scope!} material={material} threadId={threadId} onAgain={onAgain} /> : <Reading onPage={onPage} />;
}

function useClose() {
  const router = useRouter();
  return () => goBack(router, '/');
}

function NothingToQuizOn({ onPage }: { onPage: boolean }) {
  const colors = useColors();
  const close = useClose();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.nothing}>
        <Text accessibilityRole="header" style={[styles.nothingTitle, { color: colors.ink }]}>
          Nothing to quiz on
        </Text>
        <Text style={[styles.text, { color: colors.body }]}>
          {onPage
            ? 'There’s nothing on this page to quiz you on yet. Write on it in the web app, then try again.'
            : 'There’s nothing here to quiz you on yet. Write some notes, then try again.'}
        </Text>
        <Button label="Close" variant="accent" onPress={close} />
      </View>
    </SafeAreaView>
  );
}

function Reading({ onPage }: { onPage: boolean }) {
  const colors = useColors();
  const close = useClose();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <Header onClose={close} />
      <Writing onPage={onPage} />
    </SafeAreaView>
  );
}

function Header({ title, onClose }: { title?: string; onClose(): void }) {
  const colors = useColors();
  return (
    <View style={[styles.header, { borderColor: colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="End quiz"
        onPress={onClose}
        style={[styles.close, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <CloseIcon color={colors.ink} />
      </Pressable>
      {title !== undefined && (
        <Text {...barText} accessibilityRole="header" numberOfLines={2} style={[styles.title, { color: colors.ink }]}>
          {title}
        </Text>
      )}
    </View>
  );
}

function Writing({ onPage }: { onPage: boolean }) {
  const colors = useColors();
  const label = `Writing questions from ${onPage ? 'this page' : 'your notes'}…`;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.writing}>
      <ActivityIndicator color={colors.secondary} />
      <Text style={[styles.text, styles.writingText, { color: colors.secondary }]}>{label}</Text>
    </View>
  );
}

type QuizProps = { scope: QuizScope; material: QuizMaterial; threadId: string | undefined; onAgain(): void };

function Quiz({ scope, material, threadId, onAgain }: QuizProps) {
  const colors = useColors();
  const close = useClose();
  const aboveKeyboard = useKeyboardLift();
  const ai = useAiConnectivity();
  const offline = ai === 'offline' || ai === 'off';
  const quiz = useQuiz(scope, material, threadId);
  const onPage = scope.kind === 'page';
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [ending, setEnding] = useState(false);
  const { questions, answers, index, finished, losing } = quiz;
  const askThen = (leave: () => void) => (losing ? setLeaving(() => leave) : leave());

  usePreventRemove(losing !== undefined && !ending, ({ repeat }) => setLeaving(() => repeat));

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} onLayout={aboveKeyboard.onContainerLayout}>
      <View style={[styles.screen, { paddingBottom: aboveKeyboard.lift }]} onLayout={aboveKeyboard.onLayout}>
        <Header title={`${material.title} · ${material.from}`} onClose={() => askThen(close)} />
        {ai === 'off' && (
          <Notices>
            <View style={[styles.off, { backgroundColor: colors.chip }]}>
              <AiOff inBar>AI is off, so there are no quizzes.</AiOff>
            </View>
          </Notices>
        )}
        {ai === 'offline' && (
          <Notice>The quiz needs a connection. It carries on when you’re back online.</Notice>
        )}
        {quiz.failed ? (
          <View style={styles.state}>
            <Text accessibilityRole="alert" style={[styles.text, { color: colors.ink }]}>
              {`Study AI couldn’t write a quiz from ${onPage ? 'this page' : 'these notes'}. Try again in a moment.`}
            </Text>
            <Button label="Try again" variant="accent" disabled={offline} onPress={quiz.askAgain} />
          </View>
        ) : !questions ? (
          <Writing onPage={onPage} />
        ) : (
          <>
            {finished ? (
              <QuizResults quiz={quiz} questions={questions} offline={offline} onAgain={() => askThen(onAgain)} onDone={() => askThen(close)}>
                <Progress answers={answers} index={index} label="Quiz complete" tally={quizProgress(answers, index).tally} />
              </QuizResults>
            ) : (
              // Each question starts at its top, with a dictation of its own.
              <QuestionBody
                key={index}
                quiz={quiz}
                question={questions[index]}
                answer={answers[index]}
                last={index === questions.length - 1}
                offline={offline}
                paused={leaving !== null && losing !== undefined}
              >
                <Modes mode={quiz.mode} onChange={quiz.setMode} />
                <Progress
                  answers={answers}
                  index={index}
                  label={`Question ${index + 1} of ${questions.length}`}
                  tally={quizProgress(answers, index).tally ?? QUIZ_MODES.find(({ mode }) => mode === quiz.mode)!.formats}
                />
              </QuestionBody>
            )}
          </>
        )}
      </View>
      {leaving && losing && (
        <ConfirmDialog
          icon={<CloseIcon color={colors.danger} size={24} />}
          title="End this quiz?"
          message={losing}
          confirm="End quiz"
          cancel="Keep going"
          onConfirm={() => {
            setEnding(true);
            leaving();
          }}
          onCancel={() => setLeaving(null)}
        />
      )}
    </SafeAreaView>
  );
}

function Notice({ children }: { children: ReactNode }) {
  const colors = useColors();
  return (
    <Notices>
      <Text {...barText} accessibilityRole="alert" style={[styles.notice, { color: colors.ink, backgroundColor: colors.chip }]}>
        {children}
      </Text>
    </Notices>
  );
}

function Modes({ mode, onChange }: { mode: QuizMode; onChange(mode: QuizMode): void }) {
  const colors = useColors();
  return (
    <View style={styles.modes}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Questions" style={[styles.switch, { backgroundColor: colors.sunken }]}>
        {QUIZ_MODES.map((choice) => {
          const checked = choice.mode === mode;
          return (
            <Pressable
              key={choice.mode}
              accessibilityRole="radio"
              accessibilityLabel={choice.label}
              accessibilityHint={choice.hint}
              accessibilityState={{ checked }}
              onPress={() => onChange(choice.mode)}
              style={[styles.mode, checked && { backgroundColor: colors.card }]}
            >
              <Text {...barText} style={[styles.modeText, checked && styles.modeChosen, { color: checked ? colors.ink : colors.body }]}>{choice.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.hint, { color: colors.secondary }]}>{QUIZ_MODES.find((choice) => choice.mode === mode)!.hint}</Text>
    </View>
  );
}

function Progress({ answers, index, label, tally }: { answers: QuizAnswer[]; index: number; label: string; tally?: string }) {
  const colors = useColors();
  return (
    <View style={styles.progress}>
      <View style={styles.progressText}>
        <Text style={[styles.progressLabel, { color: colors.secondary }]}>{label}</Text>
        <Text style={[styles.progressLabel, { color: colors.secondary }]}>{tally}</Text>
      </View>
      <View accessible accessibilityRole="image" accessibilityLabel={quizProgress(answers, index).said} style={styles.segments}>
        {answers.map(({ outcome }, i) => (
          <View
            key={i}
            style={[
              styles.segment,
              { backgroundColor: outcome ? outcomeColor(colors, outcome) : i === index ? colors.ink : colors.border },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  notice: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  off: {
    paddingHorizontal: 20,
  },
  nothing: {
    flex: 1,
    justifyContent: 'center',
    gap: 14,
    padding: 24,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  nothingTitle: {
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 30,
  },
  text: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  state: {
    gap: 14,
    padding: 20,
  },
  writing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 20,
  },
  writingText: {
    flex: 1,
  },
  modes: {
    gap: 6,
  },
  switch: {
    flexDirection: 'row',
    gap: 3,
    padding: 3,
    borderRadius: 14,
  },
  mode: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    textAlign: 'center',
  },
  modeChosen: {
    fontFamily: fonts.bodyBold,
  },
  hint: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
  progress: {
    gap: 8,
  },
  progressText: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
  },
  progressLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  segments: {
    flexDirection: 'row',
    gap: 6,
  },
  segment: {
    flex: 1,
    height: 8,
    borderRadius: 4,
  },
});

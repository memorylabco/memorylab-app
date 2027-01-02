import type { Message, ReadSource } from '@memorylab/agent';
import { answerText } from '@memorylab/agent/answerText';
import { turnsOf } from '@memorylab/agent/changeParts';
import { EXPLAIN_AGAIN, explainedIn } from '@memorylab/agent/explain';
import { linkedToo, type OpenDocument } from '@memorylab/agent/screenContext';
import type { Working } from '@memorylab/agent/steps';
import { getDocument, type Database } from '@memorylab/storage';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AiOff } from '@/ai/AiOff';
import { useAiConnectivity } from '@/ai/useAi';
import { appendWords } from '@/capture/draft';
import { DictateButton, DictationBar, onAccent, PillButton } from '@/capture/parts';
import { useDictation } from '@/capture/useDictation';
import { readingColumn } from '@/components/column';
import { goBack } from '@/components/goBack';
import { GrowingField } from '@/components/GrowingField';
import { CheckIcon, ChevronDownIcon, CloseIcon, StopIcon } from '@/components/icons';
import { useKeyboardLift } from '@/components/keyboardLift';
import { barText, useLargeText } from '@/components/largeText';
import { Notices } from '@/components/Notices';
import { largestScale, Text } from '@/components/Text';
import { QuizLeft } from '@/quiz/QuizLeft';
import { QuizResult } from '@/quiz/QuizResult';
import { quizOn } from '@/quiz/quizOn';
import { Report } from '@/report/Report';
import { appDatabase } from '@/storage/appDatabase';
import { useContent, useUserId } from '@/storage/useContent';
import { Markdown } from '@/markdown/Markdown';
import { fonts, useColors } from '@/theme';
import { newNotePlace, threadsWithWritingLeft, writingLeft } from '@/writing/keptWriting';
import { useKeepWriting, useWritingLeft } from '@/writing/useKeptWriting';
import { questionSent, questionToAsk } from './askedInApp';
import { AnswerActions } from './AnswerActions';
import { ProposedChanges, ReviewedChanges } from './Changes';
import { Drafts } from './Drafts';
import { Explained } from './Explained';
import { replacedDrafts } from './draftNotes';
import { messagePlaceOver, useOpenDocument } from './openDocument';
import { Prompts } from './Prompts';
import { promptsFor, promptText, type Prompt } from './promptsFor';
import { Question } from './Question';
import { messageBefore, reportedAnswer } from './reported';
import { Sources } from './Sources';
import { ThreadList } from './ThreadList';
import { stopKey, useStudyAi, type StudyAi } from './useStudyAi';

type MessageWriting = { threadId: string | null; text: string };

const noteLeft = (db: Database, userId: string) => writingLeft(db, userId, newNotePlace) !== undefined;

const threadWithWritingLeft = (db: Database, userId: string) =>
  threadsWithWritingLeft(db, userId).find((id) => getDocument(db, userId, id));

/** Study AI, which answers questions from the user's notes, and drafts notes from what they tell it. Opened over a note, a deck or a page, it reads that too. Opened with a question `asked` in the app, it sends that in a new conversation. */
export function StudyAiScreen({ over, asked }: { over: OpenDocument | null; asked?: string }) {
  const colors = useColors();
  const large = useLargeText();
  const router = useRouter();
  const place = messagePlaceOver(over);
  const left = useWritingLeft<MessageWriting>(place);
  const leftIn = useContent(threadWithWritingLeft);
  const [toAsk, setToAsk] = useState(() => questionToAsk(asked));
  const [goOnIn] = useState(toAsk ? undefined : ((over ? undefined : leftIn) ?? left?.threadId));
  const [text, setText] = useState(left?.text ?? '');
  const field = useRef(text);
  field.current = text;
  const ai = useStudyAi({
    goOnIn,
    left: goOnIn === left?.threadId ? left?.text : undefined,
    over,
    openQuiz: (scope, thread) => {
      Keyboard.dismiss();
      router.push(quizOn(scope, thread));
    },
    // The user can have started another message since.
    writeAgain: (message) => {
      if (field.current.trim()) return false;
      field.current = message;
      setText(message);
      return true;
    },
  });
  const reading = useOpenDocument(over);
  const unfinishedNote = useContent(noteLeft);
  const connectivity = useAiConnectivity();
  const offline = connectivity === 'offline';
  const off = connectivity === 'off';
  const aboveKeyboard = useKeyboardLift();
  const scroll = useRef<ScrollViewInstance>(null);
  const [listing, setListing] = useState(false);
  const intoMessage = (heard: string) => setText((current) => appendWords(current, heard));
  // The field that takes what is heard: the one whose Dictate was pressed.
  const hearing = useRef(intoMessage);
  const dictation = useDictation((heard) => hearing.current(heard));
  const dictateInto = (field: (heard: string) => void) => ({
    ...dictation,
    start: () => {
      hearing.current = field;
      return dictation.start();
    },
  });
  // A message on its way is kept too, as its reply can fail to come.
  const writing = text.trim() ? text : (ai.sending?.message ?? '');
  const threadId = ai.ready ? ai.threadId : (goOnIn ?? null);
  const question = ai.stop?.type === 'clarification' ? ai.stop : null;
  const explained = ai.sending || ai.stop ? null : explainedIn(ai.history);
  useKeepWriting(place, writing ? { threadId, text: writing } : null);
  const started = ai.history.length > 0 || ai.sending !== null;
  // A draft saved or removed changes the conversation's height too, but only new messages, or another thread, scroll it.
  const shownMessages = useRef('');
  const followNewMessages = () => {
    if (!started || listing) return;
    const shown = `${ai.threadId}:${ai.history.length}:${ai.stop?.id ?? ''}`;
    if (ai.sending || shown !== shownMessages.current) scroll.current?.scrollToEnd();
    shownMessages.current = shown;
  };
  // The conversation comes back from the list at its top, to be scrolled to its end.
  useEffect(() => {
    shownMessages.current = '';
  }, [listing]);
  const canSend = ai.ready && !offline && !off && !ai.busy && !dictation.listening;
  const canList = ai.ready && !ai.busy;

  const focused = useRef(false);
  // As the keyboard goes, iOS corrects the last word typed, which would put the whole message back in the field.
  const leaving = useRef(false);
  const sendField = () => {
    if (!canSend || !ai.send(text)) return;
    field.current = '';
    setText('');
    leaving.current = focused.current;
  };

  const sending = ai.sending !== null;
  useEffect(() => {
    if (sending) Keyboard.dismiss();
    else leaving.current = false;
  }, [sending]);

  const input = useRef<TextInputInstance>(null);
  // Counts the messages a prompt has started, each of which puts the cursor after its words once the field holds them.
  const [begun, setBegun] = useState(0);
  useEffect(() => {
    if (!begun) return;
    input.current?.focus();
    // A field that has the focus already keeps its cursor where the user left it.
    input.current?.setSelection(field.current.length, field.current.length);
  }, [begun]);

  const choose = (prompt: Prompt) => {
    if (!canSend) return;
    if (prompt.quiz) {
      Keyboard.dismiss();
      router.push(quizOn(prompt.quiz));
    } else if (prompt.starts) {
      const { starts } = prompt;
      setText((current) => (current.startsWith(starts) ? current : starts + current));
      setBegun((count) => count + 1);
    } else {
      ai.send(promptText(prompt), prompt.about);
    }
  };

  // Study AI takes a message only once it has loaded.
  useEffect(() => {
    if (!toAsk || !ai.ready || off) return;
    ai.send(toAsk);
    questionSent(asked!);
    setToAsk(undefined);
  }, [toAsk, ai.ready, off]);

  const openSource = ({ id, page }: ReadSource) => {
    dictation.stop();
    // The note underneath may hold writing, and opening it again would leave nothing to go back to.
    if (over?.id === id) goBack(router, '/');
    else router.push({ pathname: page ? '/page/[id]' : '/note/[id]', params: { id } });
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} onLayout={aboveKeyboard.onContainerLayout}>
      <View style={[styles.screen, { paddingBottom: aboveKeyboard.lift }]} onLayout={aboveKeyboard.onLayout}>
        <View style={[styles.header, { borderColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={() => goBack(router, '/')}
            style={[styles.close, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <CloseIcon color={colors.ink} />
          </Pressable>
          <ThreadTitle
            threadId={ai.threadId}
            listing={listing}
            disabled={!canList}
            onPress={() => {
              // The list has no Stop, and what is heard would go to whichever conversation is chosen.
              if (!listing) dictation.stop();
              setListing(!listing);
            }}
          />
          <View style={styles.close} />
        </View>
        {off && (
          <Notices>
            <View style={{ backgroundColor: colors.chip }}>
              <AiOff inBar style={styles.off}>
                AI is off, so Study AI can’t answer.
              </AiOff>
            </View>
          </Notices>
        )}
        {offline && (
          <Notices>
            <View style={{ backgroundColor: colors.chip }}>
              <Text {...barText} accessibilityRole="alert" style={[styles.offline, { color: colors.ink }]}>
                <Text style={styles.bold}>Offline.</Text> Study AI needs a connection. Write a note yourself, and it syncs when
                you’re back online.
              </Text>
            </View>
          </Notices>
        )}

        {reading && !offline && !off && !listing && (
          <View style={[styles.readingBar, { borderColor: colors.border }]}>
            <Text {...barText} numberOfLines={2} style={[styles.reading, { color: colors.secondary }]}>
              Reading <Text style={[styles.bold, { color: colors.ink }]}>{reading.title}</Text>
              {linkedToo(reading)}
            </Text>
          </View>
        )}

        <ScrollView
          // Its own scroll view, so the list opens at its top however far the conversation was scrolled.
          key={listing ? 'list' : 'conversation'}
          ref={scroll}
          style={styles.screen}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onContentSizeChange={followNewMessages}
        >
          {listing ? (
            <ThreadList
              current={ai.threadId}
              onChoose={async (id) => {
                // The composer comes back only once the conversation chosen is the one a message continues.
                if (!(await ai.openThread(id))) return;
                // A question still waiting for AI was for a conversation of its own.
                setToAsk(undefined);
                setListing(false);
              }}
            />
          ) : started ? (
            <>
              <Conversation ai={ai} beforeEdit={dictation.stop} onOpenSource={openSource} />
              {explained && (
                <Explained
                  level={explained.level}
                  disabled={!canSend}
                  onLevel={(level) => canSend && ai.send(EXPLAIN_AGAIN[level])}
                  onQuiz={() => {
                    Keyboard.dismiss();
                    router.push(quizOn({ kind: 'selection', text: explained.quote, sourceId: explained.sourceId }));
                  }}
                />
              )}
              {ai.stop?.type === 'operation-review' && (
                <ProposedChanges
                  key={stopKey(ai.stop)}
                  threadId={ai.threadId!}
                  review={ai.stop}
                  disabled={!canSend}
                  message={messageBefore(ai.history, ai.history.length)}
                  beforeReport={dictation.stop}
                  onAnswer={ai.decide}
                />
              )}
              {question && (
                <Question
                  key={stopKey(question)}
                  threadId={ai.threadId!}
                  question={question}
                  message={messageBefore(ai.history, ai.history.length)}
                  dictateInto={dictateInto}
                  disabled={!canSend}
                  beforeReport={dictation.stop}
                  onAnswer={ai.answer}
                />
              )}
            </>
          ) : toAsk ? null : (
            <Welcome over={over} disabled={!canSend} onChoose={choose} />
          )}
        </ScrollView>

        {!listing && (
          <>
            {ai.failed && (
              <Notices>
                <View style={readingColumn}>
                  <Text {...barText} accessibilityRole="alert" style={[styles.failed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
                    Study AI couldn’t answer. Try again.
                  </Text>
                </View>
              </Notices>
            )}
            <DictationBar dictation={dictation} />
            <View style={[styles.composer, { borderColor: colors.border }]}>
              <GrowingField
                ref={input}
                accessibilityLabel="Message"
                placeholder="Ask, or say what to remember"
                placeholderTextColor={colors.secondary}
                maxFontSizeMultiplier={largestScale(styles.field)}
                minHeight={44}
                value={text}
                onChangeText={(typed) => {
                  if (!leaving.current) setText(typed);
                }}
                onFocus={() => {
                  focused.current = true;
                  leaving.current = false;
                }}
                onBlur={() => {
                  focused.current = false;
                  leaving.current = false;
                }}
                style={[styles.field, large && styles.shorterField, { color: colors.ink, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <View style={styles.actions}>
                <DictateButton dictation={dictateInto(intoMessage)} />
                {!over && (
                  <PillButton
                    {...barText}
                    label={unfinishedNote ? 'Continue your note' : 'Write it myself'}
                    variant="plain"
                    onPress={() => {
                      dictation.stop();
                      router.replace('/capture');
                    }}
                  />
                )}
                {/* Each has its own key, or a finger put down on one and lifted once it is the other would press that. */}
                {ai.sending ? (
                  <PillButton
                    key="stop"
                    {...barText}
                    label="Stop"
                    accessibilityLabel="Stop answering"
                    disabled={!ai.sending.canStop}
                    onPress={ai.stopAnswer}
                    style={styles.send}
                  >
                    <StopIcon color={onAccent} />
                  </PillButton>
                ) : (
                  <PillButton key="send" {...barText} label="Send" disabled={!canSend || !text.trim()} onPress={sendField} style={styles.send} />
                )}
              </View>
            </View>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

// What the welcome says over what is open.
const OVER = {
  note: {
    question: 'What do you want to know about this note?',
    lead: 'I read it with each message, with the changes you haven’t saved and the notes it links to.',
  },
  deck: {
    question: 'What do you want to know about this deck?',
    lead: 'I know which deck you’re in, and read its notes when your question needs them.',
  },
  page: {
    question: 'What do you want to know about this page?',
    lead: 'I read it with each message.',
  },
};

function Welcome({ over, disabled, onChoose }: { over: OpenDocument | null; disabled: boolean; onChoose: (prompt: Prompt) => void }) {
  const colors = useColors();
  const userId = useUserId();
  // Chosen once, as that reads every note, and so that a sync can't move one as it is pressed.
  const [prompts] = useState(() => promptsFor(appDatabase(), userId, over));
  const about = over ? OVER[over.contentType] : undefined;
  return (
    <View style={styles.welcome}>
      <Text style={[styles.question, { color: colors.ink }]}>{about?.question ?? 'What do you want to ask or remember?'}</Text>
      <Text style={[styles.lead, { color: colors.secondary }]}>
        {about?.lead ??
          'Ask about your notes, or anything you’re studying. Or tell me a word, a fact or an idea to remember: I’ll draft ' +
            'the note and its card, and nothing is added to your notes until you save it.'}
      </Text>
      <View style={styles.prompts}>
        <Prompts prompts={prompts} disabled={disabled} onChoose={onChoose} />
      </View>
    </View>
  );
}

function ThreadTitle({
  threadId,
  listing,
  disabled,
  onPress,
}: {
  threadId: string | null;
  listing: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const name = useContent(
    useCallback((db, userId) => {
      const thread = threadId ? getDocument(db, userId, threadId) : undefined;
      return typeof thread?.name === 'string' && thread.name !== 'New thread' ? thread.name : 'Study AI';
    }, [threadId]),
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={listing ? 'Goes back to the conversation' : 'Shows earlier conversations'}
      accessibilityState={{ disabled, expanded: listing }}
      disabled={disabled}
      onPress={onPress}
      style={styles.titleButton}
    >
      <Text {...barText} accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: colors.ink }]}>
        {name}
      </Text>
      <View style={listing && styles.flipped}>
        <ChevronDownIcon color={colors.secondary} />
      </View>
    </Pressable>
  );
}

function Conversation({ ai, beforeEdit, onOpenSource }: { ai: StudyAi; beforeEdit(): void; onOpenSource(source: ReadSource): void }) {
  const colors = useColors();
  const replaced = replacedDrafts(ai.history);
  return (
    <View accessibilityLabel="Conversation" style={styles.conversation}>
      {turnsOf(ai.history).map((turn) => {
        const index = turn.last;
        const kept = ai.kept
          .filter((entry) => entry.after === index + 1)
          .map(({ text }, i) => <Said key={`${index}-${i}`} message={{ role: 'assistant', content: text }} writing />);
        if ('results' in turn) {
          const batch = turn.results.find((result) => result.batch)?.batch;
          return [
            <ReviewedChanges
              key={index}
              results={turn.results}
              undo={ai.undoState(batch)}
              message={messageBefore(ai.history, index)}
              beforeReport={beforeEdit}
              onUndo={() => void (batch && ai.undo(batch))}
            />,
            kept,
          ];
        }
        const { message } = turn;
        if (message.role === 'quiz-started') return [!message.finished && <QuizLeft key={index} quiz={message} threadId={ai.threadId!} />, kept];
        if (message.role === 'quiz-summary') return [<QuizResult key={index} record={message.record} beforeReport={beforeEdit} />, kept];
        if (message.role !== 'assistant') return [<Said key={index} message={message} />, kept];
        const { drafts } = message;
        const text = answerText(message.content);
        const report = (
          <Report
            reported={() => ({ kind: 'answer', text: reportedAnswer(message), message: messageBefore(ai.history, index) })}
            name="Report answer"
            beforeOpen={beforeEdit}
          />
        );
        return (
          <View key={index} style={styles.answer}>
            <Said message={message} />
            {(!drafts || message.read) && <Sources answer={message} onOpen={onOpenSource} />}
            {text.trim() !== '' ? (
              <AnswerActions
                threadId={ai.threadId!}
                at={index}
                text={text}
                onlyCopy={!!drafts || ai.history[index - 1]?.role === 'operation-result'}
                ai={ai}
                beforeEdit={beforeEdit}
              >
                {report}
              </AnswerActions>
            ) : (
              drafts && report
            )}
            {drafts && <Drafts threadId={ai.threadId!} drafts={drafts} replaced={replaced} ai={ai} beforeEdit={beforeEdit} />}
          </View>
        );
      })}
      {ai.sending && (
        <>
          {ai.sending.message !== null && <Said message={{ role: 'user', content: ai.sending.message }} />}
          <Steps working={ai.sending.working} />
          {ai.sending.working.text !== '' && <Said message={{ role: 'assistant', content: ai.sending.working.text }} writing />}
        </>
      )}
    </View>
  );
}

function Steps({ working }: { working: Working }) {
  const colors = useColors();
  return (
    <View accessibilityLiveRegion="polite" style={styles.steps}>
      {working.steps.map((step, index) => (
        <View key={index} style={styles.step}>
          <CheckIcon color={colors.secondary} size={14} />
          <Text style={[styles.stepText, { color: colors.secondary }]}>{step}</Text>
        </View>
      ))}
      <Text accessibilityRole="progressbar" style={[styles.stepText, { color: colors.secondary }]}>
        {working.current}…
      </Text>
    </View>
  );
}

function Said({ message, writing }: { message: Message; writing?: boolean }) {
  const colors = useColors();
  if (message.role === 'user') {
    return (
      <View style={[styles.user, { backgroundColor: colors.plus }]}>
        <Text style={[styles.message, { color: colors.onPlus }]}>{message.content}</Text>
      </View>
    );
  }
  if (message.role === 'clarification-result') {
    return (
      <Text style={[styles.message, { color: colors.secondary }]}>
        {message.question} <Text style={[styles.bold, { color: colors.ink }]}>{message.answer}</Text>
      </Text>
    );
  }
  if (message.role !== 'assistant' || !message.content) return null;
  return <Markdown answer writing={writing} text={answerText(message.content)} style={[styles.message, { color: colors.ink }]} />;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleButton: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  title: {
    flexShrink: 1,
    textAlign: 'center',
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  flipped: {
    transform: [{ rotate: '180deg' }],
  },
  readingBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  reading: {
    ...readingColumn,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: 8,
    paddingHorizontal: 20,
  },
  offline: {
    ...readingColumn,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  off: {
    ...readingColumn,
    paddingHorizontal: 20,
  },
  bold: {
    fontFamily: fonts.bodyBold,
  },
  body: {
    ...readingColumn,
    flexGrow: 1,
    padding: 20,
  },
  welcome: {
    flex: 1,
    justifyContent: 'center',
    gap: 12,
  },
  question: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
  },
  lead: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  prompts: {
    marginTop: 8,
  },
  conversation: {
    gap: 14,
  },
  answer: {
    gap: 10,
  },
  user: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    borderRadius: 18,
    borderBottomRightRadius: 6,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  steps: {
    gap: 6,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepText: {
    flexShrink: 1,
    fontFamily: fonts.body,
    fontSize: 14,
  },
  failed: {
    marginHorizontal: 12,
    marginVertical: 8,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
    overflow: 'hidden',
  },
  composer: {
    ...readingColumn,
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  field: {
    maxHeight: 140,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 11,
    fontFamily: fonts.body,
    fontSize: 15,
  },
  shorterField: {
    maxHeight: 100,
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

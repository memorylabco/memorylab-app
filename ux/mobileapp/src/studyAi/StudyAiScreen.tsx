import type { Message } from '@memorylab/agent';
import { getDocument, type Database } from '@memorylab/storage';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { appendWords } from '@/capture/draft';
import { DictateButton, DictationBar, PillButton } from '@/capture/parts';
import { useConnectivity } from '@/capture/useConnectivity';
import { useDictation } from '@/capture/useDictation';
import { goBack } from '@/components/goBack';
import { ChevronDownIcon, CloseIcon } from '@/components/icons';
import { useKeyboardLift } from '@/components/keyboardLift';
import { barText, useLargeText } from '@/components/largeText';
import { Notices } from '@/components/Notices';
import { largestScale, Text } from '@/components/Text';
import { QuizResult } from '@/quiz/QuizResult';
import { useContent } from '@/storage/useContent';
import { Markdown } from '@/markdown/Markdown';
import { fonts, useColors } from '@/theme';
import { messagePlace, newNotePlace, threadsWithDraftsLeft, writingLeft } from '@/writing/keptWriting';
import { useKeepWriting, useWritingLeft } from '@/writing/useKeptWriting';
import { Drafts } from './Drafts';
import { replacedDrafts } from './draftNotes';
import { ThreadList } from './ThreadList';
import { useStudyAi, type StudyAi } from './useStudyAi';

const EXAMPLES = ['Add the word ubiquitous', 'Add these: ephemeral, laconic, sanguine', 'How vaccines train the immune system'];

type MessageWriting = { threadId: string | null; text: string };

const noteLeft = (db: Database, userId: string) => writingLeft(db, userId, newNotePlace) !== undefined;

const threadWithDraftLeft = (db: Database, userId: string) =>
  threadsWithDraftsLeft(db, userId).find((id) => getDocument(db, userId, id));

/** Study AI opened from +, which drafts notes from what the user tells it. */
export function StudyAiScreen() {
  const colors = useColors();
  const large = useLargeText();
  const router = useRouter();
  const left = useWritingLeft<MessageWriting>(messagePlace);
  const draftLeftIn = useContent(threadWithDraftLeft);
  const [goOnIn] = useState(draftLeftIn ?? left?.threadId);
  const ai = useStudyAi(goOnIn);
  const unfinishedNote = useContent(noteLeft);
  const offline = useConnectivity() === 'offline';
  const aboveKeyboard = useKeyboardLift();
  const scroll = useRef<ScrollViewInstance>(null);
  const [text, setText] = useState(left?.text ?? '');
  const [listing, setListing] = useState(false);
  const dictation = useDictation((heard) => setText((current) => appendWords(current, heard)));
  // A message on its way is kept too, as its reply can fail to come.
  const writing = text.trim() ? text : (ai.sending?.message ?? '');
  const threadId = ai.ready ? ai.threadId : (goOnIn ?? null);
  useKeepWriting(messagePlace, writing ? { threadId, text: writing } : null);
  const started = ai.history.length > 0 || ai.sending !== null;
  // A draft saved or removed changes the conversation's height too, but only new messages, or another thread, scroll it.
  const shownMessages = useRef('');
  const followNewMessages = () => {
    if (!started || listing) return;
    const shown = `${ai.threadId}:${ai.history.length}`;
    if (ai.sending || shown !== shownMessages.current) scroll.current?.scrollToEnd();
    shownMessages.current = shown;
  };
  // The conversation comes back from the list at its top, to be scrolled to its end.
  useEffect(() => {
    shownMessages.current = '';
  }, [listing]);
  const canSend = ai.ready && !offline && !ai.busy && !dictation.listening;
  const canList = ai.ready && !ai.busy;

  const sendField = () => {
    if (canSend && ai.send(text)) setText('');
  };

  // A message whose reply failed goes back in the field to send again, unless the user has started another.
  useEffect(() => {
    if (ai.failed) setText((current) => (current.trim() ? current : ai.failed!));
  }, [ai.failed]);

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
        {offline && (
          <Notices>
            <Text {...barText} accessibilityRole="alert" style={[styles.offline, { color: colors.ink, backgroundColor: colors.chip }]}>
              <Text style={styles.bold}>Offline.</Text> AI drafting is off. Write the note yourself, and it syncs when you’re
              back online.
            </Text>
          </Notices>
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
                if (await ai.openThread(id)) setListing(false);
              }}
            />
          ) : started ? (
            <Conversation ai={ai} beforeEdit={dictation.stop} />
          ) : (
            <View style={styles.welcome}>
              <Text style={[styles.question, { color: colors.ink }]}>What do you want to remember?</Text>
              <Text style={[styles.lead, { color: colors.secondary }]}>
                Tell me a word, a fact or an idea. I’ll draft the note and its card, and nothing is added to your notes until you save it.
              </Text>
              <View style={styles.examples}>
                {EXAMPLES.map((example) => (
                  <PillButton
                    key={example}
                    label={example}
                    variant="outline"
                    disabled={!canSend}
                    onPress={() => canSend && ai.send(example)}
                    style={styles.example}
                  />
                ))}
              </View>
            </View>
          )}
        </ScrollView>

        {!listing && (
          <>
            {ai.failed && (
              <Notices>
                <Text {...barText} accessibilityRole="alert" style={[styles.failed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
                  Study AI couldn’t answer. Try again.
                </Text>
              </Notices>
            )}
            <DictationBar dictation={dictation} />
            <View style={[styles.composer, { borderColor: colors.border }]}>
              <TextInput
                accessibilityLabel="Message"
                placeholder="Tell Study AI what to remember"
                placeholderTextColor={colors.secondary}
                multiline
                maxFontSizeMultiplier={largestScale(styles.field)}
                value={text}
                onChangeText={setText}
                style={[styles.field, large && styles.shorterField, { color: colors.ink, backgroundColor: colors.card, borderColor: colors.border }]}
              />
              <View style={styles.actions}>
                <DictateButton dictation={dictation} />
                <PillButton
                  {...barText}
                  label={unfinishedNote ? 'Continue your note' : 'Write it myself'}
                  variant="plain"
                  onPress={() => {
                    if (dictation.listening) dictation.stop();
                    router.replace('/capture');
                  }}
                />
                <PillButton {...barText} label="Send" disabled={!canSend || !text.trim()} onPress={sendField} style={styles.send} />
              </View>
            </View>
          </>
        )}
      </View>
    </SafeAreaView>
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

function Conversation({ ai, beforeEdit }: { ai: StudyAi; beforeEdit(): void }) {
  const colors = useColors();
  const replaced = replacedDrafts(ai.history);
  return (
    <View accessibilityLabel="Conversation" style={styles.conversation}>
      {ai.history.map((message, index) =>
        message.role === 'assistant' && message.drafts ? (
          <View key={index} style={styles.drafted}>
            <Said message={message} />
            <Drafts threadId={ai.threadId!} drafts={message.drafts} replaced={replaced} ai={ai} beforeEdit={beforeEdit} />
          </View>
        ) : (
          <Said key={index} message={message} />
        ),
      )}
      {ai.sending && (
        <>
          <Said message={{ role: 'user', content: ai.sending.message }} />
          {ai.sending.reply ? (
            <Said message={{ role: 'assistant', content: ai.sending.reply }} writing />
          ) : (
            <Text accessibilityRole="progressbar" style={[styles.thinking, { color: colors.secondary }]}>
              Thinking…
            </Text>
          )}
        </>
      )}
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
  if (message.role === 'quiz-summary') return <QuizResult record={message.record} />;
  if (message.role !== 'assistant' || !message.content) return null;
  return <Markdown answer writing={writing} text={message.content} style={[styles.message, { color: colors.ink }]} />;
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
  offline: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  bold: {
    fontFamily: fonts.bodyBold,
  },
  body: {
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
  examples: {
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 8,
  },
  example: {
    paddingVertical: 8,
  },
  conversation: {
    gap: 14,
  },
  drafted: {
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
  thinking: {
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
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  field: {
    minHeight: 44,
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

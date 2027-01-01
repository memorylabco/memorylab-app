import type { Message } from '@memorylab/agent';
import { answerText } from '@memorylab/agent/answerText';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { PillButton } from '@/capture/parts';
import { GrowingField } from '@/components/GrowingField';
import { largestScale, Text } from '@/components/Text';
import { Button } from '@/decks/ui';
import { Markdown } from '@/markdown/Markdown';
import { fonts, useColors } from '@/theme';

const LONGEST_WAIT = 30_000;
const LONGEST_COMMENT = 2_000;

type Answer = Extract<Message, { role: 'assistant' }>;

/** An answer's words as it was given, with the notes it drafted. */
export function reportedText({ content, drafts = [] }: Answer) {
  const drafted = drafts.flatMap(({ title, content, flashcard, cloze }) => [
    `**${title}**`,
    content,
    ...(flashcard ? [flashcard.front, flashcard.back, flashcard.hint] : [cloze.text]),
  ]);
  return [answerText(content), ...drafted].filter((part) => part.trim() !== '').join('\n\n');
}

/** What the person last said before the answer at a place in the history, with the question when it replied to one. */
export function messageAnswered(history: Message[], at: number): string | undefined {
  for (const message of history.slice(0, at).reverse()) {
    if (message.role === 'user') return message.content;
    if (message.role === 'clarification-result') return `${message.question} ${message.answer}`;
  }
  return undefined;
}

type Props = {
  /** The answer's markdown, as the report holds it. */
  answer: string;
  /** What the person said that it answers. */
  message: string | undefined;
  /** Called as the report opens over the conversation. */
  beforeOpen(): void;
};

/** Reports an answer to Memory Lab as offensive or harmful, once the person has seen what the report holds. */
export function ReportAnswer({ answer, message, beforeOpen }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PillButton
        label="Report"
        accessibilityLabel="Report answer"
        variant="plain"
        onPress={() => {
          beforeOpen();
          setOpen(true);
        }}
        style={styles.report}
      />
      {open && <ReportDialog answer={answer} message={message} onClose={() => setOpen(false)} />}
    </>
  );
}

type Sending = 'no' | 'sending' | 'sent' | 'tooMany' | 'failed';

function ReportDialog({ answer, message, onClose }: Omit<Props, 'beforeOpen'> & { onClose(): void }) {
  const colors = useColors();
  const { authorizedFetch } = useAuth();
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState<Sending>('no');
  const busy = sending === 'sending';
  const close = () => {
    if (!busy) onClose();
  };

  const send = async () => {
    setSending('sending');
    const words = comment.trim();
    const report = { answer, message, ...(words ? { comment: words } : {}) };
    const { status } = await answered((signal) =>
      authorizedFetch('/ai/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(report),
        signal,
      }),
    ).catch(() => ({ status: 0 }));
    setSending(status === 204 ? 'sent' : status === 429 ? 'tooMany' : 'failed');
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={styles.centre}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close report"
          onPress={close}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        />
        <View style={[styles.dialog, { backgroundColor: colors.card }]}>
          {sending === 'sent' ? (
            <View accessibilityLiveRegion="polite" style={styles.body}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
                Report sent
              </Text>
              <Text style={[styles.text, { color: colors.body }]}>Thank you. Memory Lab will read it.</Text>
            </View>
          ) : (
            <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
              <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
                Report this answer
              </Text>
              <Text style={[styles.text, { color: colors.body }]}>
                Tell Memory Lab about an answer that is offensive or harmful. The report holds this answer, the message it answers and
                anything you write here, with the time and your account. No other note or message is sent.
              </Text>
              <View style={styles.part}>
                <Text style={[styles.label, { color: colors.secondary }]}>What’s wrong with it? (optional)</Text>
                <GrowingField
                  accessibilityLabel="What’s wrong with it?"
                  maxFontSizeMultiplier={largestScale(styles.field)}
                  maxLength={LONGEST_COMMENT}
                  minHeight={72}
                  editable={!busy}
                  value={comment}
                  onChangeText={setComment}
                  style={[styles.field, { color: colors.ink, backgroundColor: colors.background, borderColor: colors.border }]}
                />
              </View>
              {message !== undefined && (
                <View style={styles.part}>
                  <Text style={[styles.label, { color: colors.secondary }]}>Your message</Text>
                  <Text style={[styles.text, { color: colors.ink }]}>{message}</Text>
                </View>
              )}
              <View style={styles.part}>
                <Text style={[styles.label, { color: colors.secondary }]}>The answer</Text>
                <Markdown answer text={answer} style={[styles.text, { color: colors.ink }]} />
              </View>
            </ScrollView>
          )}
          {(sending === 'failed' || sending === 'tooMany') && (
            <Text accessibilityRole="alert" style={[styles.failed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
              {sending === 'failed'
                ? 'Your report couldn’t be sent. Check your connection, or try again later.'
                : 'Your report wasn’t sent. You’ve sent as many reports as you can today. Try again tomorrow.'}
            </Text>
          )}
          <View style={styles.buttons}>
            {sending === 'sent' ? (
              <Button label="Done" variant="accent" onPress={onClose} />
            ) : (
              <>
                <Button label={busy ? 'Sending…' : 'Send report'} variant="accent" disabled={busy} onPress={() => void send()} />
                <Button label="Cancel" variant="outline" disabled={busy} onPress={onClose} />
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** What a request is answered with, unless that takes too long: Android would wait for ever. */
async function answered(request: (signal: AbortSignal) => Promise<Response>) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('The request was not answered in time'));
    }, LONGEST_WAIT);
  });
  try {
    return await Promise.race([request(controller.signal), tooLong]);
  } finally {
    clearTimeout(timer);
  }
}

const styles = StyleSheet.create({
  report: {
    alignSelf: 'flex-start',
  },
  centre: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 48,
  },
  dialog: {
    borderRadius: 28,
    padding: 24,
    gap: 14,
    maxWidth: 420,
    maxHeight: '100%',
    flexShrink: 1,
    width: '100%',
    alignSelf: 'center',
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  body: {
    gap: 14,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
  },
  text: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  part: {
    gap: 6,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    lineHeight: 18,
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
    textAlignVertical: 'top',
  },
  failed: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
    overflow: 'hidden',
  },
  buttons: {
    gap: 10,
  },
});

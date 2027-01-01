import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { PillButton } from '@/capture/parts';
import { GrowingField } from '@/components/GrowingField';
import { largestScale, Text } from '@/components/Text';
import { Button } from '@/decks/ui';
import { Markdown } from '@/markdown/Markdown';
import { fonts, useColors } from '@/theme';

const LONGEST_WAIT = 30_000;
const LONGEST_COMMENT = 2_000;

/** How the dialog speaks of each kind of AI text. The content API names the kind in the report's email. */
const KINDS = {
  answer: {
    this: 'this answer',
    about: 'an answer that is',
    label: 'The answer',
    message: { named: 'the message it answers', label: 'Your message' },
    rest: 'No other note or message is sent.',
  },
  quizQuestion: {
    this: 'this question',
    about: 'a quiz question that is',
    label: 'The question',
    message: { named: 'your answer', label: 'Your answer' },
    rest: 'The question can repeat some of your notes. No other part of them is sent.',
  },
  noteChanges: {
    this: 'these changes',
    about: 'changes that are',
    label: 'The changes, as Study AI proposed them',
    message: { named: 'the message that led to them', label: 'Your message' },
    rest: 'The changes can repeat some of your notes. No other part of them is sent.',
  },
  rewrite: {
    this: 'this rewrite',
    about: 'a rewrite that is',
    label: 'The rewrite',
    message: { named: 'what you asked for', label: 'What you asked for' },
    rest: 'The rewrite can repeat some of your note. No other part of it is sent.',
  },
  newTags: {
    this: 'these tags',
    about: 'tags that are',
    label: 'The new tags',
    message: undefined,
    rest: 'No part of your note is sent.',
  },
  connectionReason: {
    this: 'this reason',
    about: 'a reason that is',
    label: 'The reason',
    message: undefined,
    rest: 'The reason can repeat some of your notes. No other part of them is sent.',
  },
  question: {
    this: 'this question',
    about: 'a question that is',
    label: 'The question',
    message: { named: 'the message that led to it', label: 'Your message' },
    rest: 'The question can repeat some of your notes. No other part of them is sent.',
  },
  conversationName: {
    this: 'this name',
    about: 'a name that is',
    label: 'The conversation’s name',
    message: undefined,
    rest: 'The name can repeat some of what you wrote. No other part of the conversation is sent.',
  },
};

/** AI text to report, all of which the dialog shows before it is sent. */
export type Reported = {
  kind: keyof typeof KINDS;
  /** The AI's text: markdown for an answer, and plain text for any other kind. */
  text: string;
  /** What the person wrote or chose to get it. */
  message?: string;
};

type Props = {
  /** Called only as the report opens, as the text can take long to put together. */
  reported(): Reported;
  /** Names the button for screen readers, as in "Report answer". */
  name: string;
  /** Called as the report opens over the screen. */
  beforeOpen?(): void;
  /** Shows the button as small secondary text, beside what matters more. */
  quiet?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Reports AI text to Memory Lab as offensive or harmful, once the person has seen what the report holds. */
export function Report({ reported, name, beforeOpen, quiet, style }: Props) {
  // The text as it was when the report opened, as a quiz question can be marked meanwhile.
  const [open, setOpen] = useState<Reported | null>(null);
  return (
    <>
      <ReportButton
        name={name}
        quiet={quiet}
        onPress={() => {
          beforeOpen?.();
          setOpen(reported());
        }}
        style={style}
      />
      {open && <ReportDialog reported={open} onClose={() => setOpen(null)} />}
    </>
  );
}

type ButtonProps = { label?: string; name?: string; quiet?: boolean; onPress(): void; style?: StyleProp<ViewStyle> };

/** The button alone, for text a sync can take off the screen while its report is open. */
export function ReportButton({ label = 'Report', name, quiet, onPress, style }: ButtonProps) {
  const colors = useColors();
  if (quiet) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={name ?? label} onPress={onPress} style={[styles.quiet, style]}>
        <Text style={[styles.quietText, { color: colors.secondary }]}>{label}</Text>
      </Pressable>
    );
  }
  return <PillButton label={label} accessibilityLabel={name} variant="plain" onPress={onPress} style={[styles.report, style]} />;
}

type Sending = 'no' | 'sending' | 'sent' | 'tooMany' | 'failed';

export function ReportDialog({ reported, onClose }: { reported: Reported; onClose(): void }) {
  const { kind, text, message } = reported;
  const said = KINDS[kind];
  const held = [said.this, ...(message !== undefined && said.message ? [said.message.named] : [])].join(', ');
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
    const report = { kind, answer: text, message, ...(words ? { comment: words } : {}) };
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
                Report {said.this}
              </Text>
              <Text style={[styles.text, { color: colors.body }]}>
                Tell Memory Lab about {said.about} offensive or harmful. The report holds {held} and anything you write here, with the
                time and your account. {said.rest}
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
              {message !== undefined && said.message && (
                <View style={styles.part}>
                  <Text style={[styles.label, { color: colors.secondary }]}>{said.message.label}</Text>
                  <Text style={[styles.text, { color: colors.ink }]}>{message}</Text>
                </View>
              )}
              <View style={styles.part}>
                <Text style={[styles.label, { color: colors.secondary }]}>{said.label}</Text>
                {kind === 'answer' ? (
                  <Markdown answer text={text} style={[styles.text, { color: colors.ink }]} />
                ) : (
                  <Text style={[styles.text, { color: colors.ink }]}>{text}</Text>
                )}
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
  quiet: {
    alignSelf: 'flex-start',
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  quietText: {
    fontFamily: fonts.body,
    fontSize: 13,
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

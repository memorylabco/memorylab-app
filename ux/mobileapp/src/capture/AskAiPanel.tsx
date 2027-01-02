import { aiClient } from '@memorylab/agent/ai';
import { askWritingAssistant, MAKE_A_LIST, quickActions } from '@memorylab/agent/writingAssistant';
import { listItems, type NoteText } from '@memorylab/core';
import type { Placement } from '@memorylab/core/rewrite';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AiOff } from '@/ai/AiOff';
import { useAiConnectivity, useAiFetch } from '@/ai/useAi';
import { readingColumn } from '@/components/column';
import { CloseIcon } from '@/components/icons';
import { barText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { useAndroidBack } from '@/components/useAndroidBack';
import type { NoteEditorHandle } from '@/editor/NoteEditor';
import type { AskedAbout, RewriteEditorState } from '@/editor/noteBridges';
import { Report } from '@/report/Report';
import { fonts, useColors } from '@/theme';
import { PillButton } from './parts';

type Editor = RefObject<NoteEditorHandle | null>;

/** Text selected in an editor that the AI is asked to rewrite, and the rewrite last put in the note. */
export function useAskAi(editor: Editor) {
  const connectivity = useAiConnectivity();
  const [state, setState] = useState<RewriteEditorState>({ askable: false, rewriteUndoable: false });
  const [asked, setAsked] = useState<({ key: number } & AskedAbout) | null>(null);
  const [used, setUsed] = useState<Placement | null>(null);
  const online = connectivity === 'online';
  return {
    online,
    offline: connectivity === 'offline',
    off: connectivity === 'off',
    // With AI off, asking says so.
    ready: (online || connectivity === 'off') && state.askable,
    asked,
    /** How the rewrite that can still be taken back went in. */
    undoable: state.rewriteUndoable && !asked ? used : null,
    onRewriteState: setState,
    open: async () => {
      const selected = await editor.current?.askAboutSelection().catch(() => null);
      if (!selected) return;
      // The keyboard would take the room the rewrite shows in.
      editor.current?.blur();
      Keyboard.dismiss();
      setAsked((last) => ({ key: (last?.key ?? 0) + 1, ...selected }));
    },
    close: () => setAsked(null),
    use: (placement: Placement) => {
      setAsked(null);
      setUsed(placement);
    },
    keep: () => setUsed(null),
  };
}

export type AskAi = ReturnType<typeof useAskAi>;

type Request = { label: string | null; text: string };

type Reply =
  | { status: 'idle' | 'asking' | 'failed' }
  | { status: 'answered'; text: string; leavesOut: string; changed: boolean };

const shapeOf = (request: Request | null) => (request?.label === MAKE_A_LIST ? 'list' : 'text');

/** Asks the AI to rewrite the selected text, and shows the rewrite before it is used. */
export function AskAiPanel({ ask, editor, note, beforeReport }: { ask: AskAi; editor: Editor; note: NoteText; beforeReport(): void }) {
  const colors = useColors();
  const aiFetch = useAiFetch();
  const { online } = ask;
  const { text: selected, around } = ask.asked!;
  const [typed, setTyped] = useState('');
  const [request, setRequest] = useState<Request | null>(null);
  const [reply, setReply] = useState<Reply>({ status: 'idle' });
  const inFlight = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      inFlight.current?.abort();
      inFlight.current = null;
    },
    [],
  );
  useAndroidBack(ask.close);

  // Going offline, or AI turned off, ends the request without an error.
  useEffect(() => {
    if (online || !inFlight.current) return;
    inFlight.current.abort();
    inFlight.current = null;
    setReply({ status: 'idle' });
  }, [online]);

  const send = async (next: Request) => {
    if (!online || !next.text.trim()) return;
    Keyboard.dismiss();
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setRequest(next);
    setReply({ status: 'asking' });
    const context = [note.title.trim(), note.content].filter(Boolean).join('\n\n');
    let answered: Reply = { status: 'failed' };
    try {
      const text = await askWritingAssistant(aiClient(aiFetch), { context, selected, request: next.text, around }, controller.signal);
      if (text) answered = { status: 'answered', text, leavesOut: await editor.current!.rewriteLeavesOut(text, shapeOf(next)), changed: false };
    } catch {
      // It says it failed, unless it was given up.
    }
    if (inFlight.current !== controller) return;
    inFlight.current = null;
    setReply(answered);
  };

  const answer = reply.status === 'answered' ? reply : null;
  const canUse = answer !== null && !answer.changed;

  const use = async (placement: Placement) => {
    if (!answer) return;
    const used = await editor.current?.useRewrite(answer.text, placement, shapeOf(request)).catch(() => false);
    if (used) ask.use(placement);
    else setReply({ ...answer, changed: true });
  };

  return (
    <View testID="ask-ai" style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.header}>
        <Text {...barText} accessibilityRole="header" numberOfLines={1} style={[styles.heading, { color: colors.ink }]}>
          Ask AI about “{selected.replace(/\s+/g, ' ')}”
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close Ask AI" onPress={ask.close} style={styles.close}>
          <CloseIcon color={colors.ink} size={18} />
        </Pressable>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {reply.status === 'asking' && (
          <View style={styles.writing}>
            <ActivityIndicator color={colors.secondary} />
            <Text style={[styles.note, { color: colors.secondary }]}>Writing…</Text>
          </View>
        )}
        {answer && (
          <View accessibilityLiveRegion="polite" style={[styles.preview, { backgroundColor: colors.accentTint }]}>
            <View style={styles.previewTop}>
              <Text style={[styles.label, { color: colors.onAccentTint }]}>Suggested rewrite</Text>
              <Report
                reported={() => ({ kind: 'rewrite', text: answer.text, message: request?.label ?? request?.text })}
                name="Report rewrite"
                beforeOpen={beforeReport}
                style={styles.report}
              />
            </View>
            {shapeOf(request) === 'list' ? (
              listItems(answer.text).map((item, at) => (
                <View key={at} style={styles.item}>
                  <Text style={[styles.answer, { color: colors.ink }]}>•</Text>
                  <Text selectable style={[styles.answer, styles.grow, { color: colors.ink }]}>
                    {item}
                  </Text>
                </View>
              ))
            ) : (
              <Text selectable style={[styles.answer, { color: colors.ink }]}>
                {answer.text}
              </Text>
            )}
          </View>
        )}
        {!!answer?.leavesOut && <Text style={[styles.note, { color: colors.ink }]}>{answer.leavesOut}</Text>}
        {answer?.changed && (
          <Text accessibilityRole="alert" style={[styles.note, { color: colors.ink }]}>
            This text changed after you asked. Select it again, and tap Ask AI.
          </Text>
        )}
        {reply.status === 'failed' && (
          <Text accessibilityRole="alert" style={[styles.note, { color: colors.ink }]}>
            The AI couldn’t answer that. Try again.
          </Text>
        )}
        {ask.off && <AiOff>AI is off, so it can’t rewrite this.</AiOff>}
        {ask.offline && (
          <Text style={[styles.note, { color: colors.ink }]}>You’re offline, so AI is paused. It comes back when you reconnect.</Text>
        )}
        <View style={styles.row}>
          {quickActions.map(({ label, request: text }) => (
            <PillButton key={label} label={label} variant="outline" disabled={!online} onPress={() => void send({ label, text })} />
          ))}
        </View>
        <View style={styles.own}>
          <TextField
            accessibilityLabel="Ask AI to change the selection"
            placeholder="Or say what to change"
            placeholderTextColor={colors.secondary}
            returnKeyType="send"
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={() => void send({ label: null, text: typed })}
            style={[styles.field, { color: colors.ink, borderColor: colors.border, backgroundColor: colors.background }]}
          />
          <PillButton label="Ask" disabled={!online || !typed.trim()} onPress={() => void send({ label: null, text: typed })} />
        </View>
      </ScrollView>
      {(answer || reply.status === 'failed') && (
        <View style={[styles.row, styles.buttons, { borderColor: colors.border }]}>
          {answer && <PillButton {...barText} label="Replace" disabled={!canUse} onPress={() => void use('replace')} />}
          {answer && <PillButton {...barText} label="Insert below" variant="outline" disabled={!canUse} onPress={() => void use('below')} />}
          <PillButton {...barText} label="Try again" variant="outline" disabled={!online} onPress={() => request && void send(request)} />
          <PillButton {...barText} label="Discard" variant="plain" onPress={ask.close} />
        </View>
      )}
    </View>
  );
}

/** Offers to take back the rewrite just put in, until the note is next written in. */
export function RewriteUndo({ ask, editor }: { ask: AskAi; editor: Editor }) {
  const colors = useColors();
  if (!ask.undoable) return null;
  return (
    <View style={[styles.undo, { backgroundColor: colors.accentTint }]}>
      <Text {...barText} accessibilityRole="alert" style={[styles.note, styles.grow, { color: colors.onAccentTint }]}>
        {ask.undoable === 'replace' ? 'Replaced with the AI version' : 'Added the AI version below'}
      </Text>
      <PillButton {...barText} label="Undo" variant="plain" onPress={() => editor.current?.undoRewrite()} />
      <Pressable accessibilityRole="button" accessibilityLabel="Keep the AI version" onPress={ask.keep} style={styles.close}>
        <CloseIcon color={colors.onAccentTint} size={18} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    ...readingColumn,
    maxHeight: '70%',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 20,
    paddingRight: 8,
  },
  heading: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexShrink: 1,
    flexGrow: 0,
  },
  body: {
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  writing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  preview: {
    gap: 6,
    padding: 14,
    borderRadius: 14,
  },
  previewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  report: {
    marginVertical: -10,
    marginRight: -14,
  },
  label: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
  },
  item: {
    flexDirection: 'row',
    gap: 8,
  },
  answer: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 24,
  },
  grow: {
    flex: 1,
  },
  note: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  own: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  field: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontFamily: fonts.body,
    fontSize: 15,
  },
  buttons: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  undo: {
    ...readingColumn,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 20,
    paddingRight: 8,
  },
});

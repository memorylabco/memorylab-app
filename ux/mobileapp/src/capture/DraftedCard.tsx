import { draftCard, type Card, type CardKind, type NoteText } from '@memorylab/core';
import { rewriteDraft, updateDocument } from '@memorylab/storage';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AiOff } from '@/ai/AiOff';
import { useAiConnectivity, useAiFetch } from '@/ai/useAi';
import { ReviseIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { Cloze, Markdown } from '@/markdown/Markdown';
import { ReportButton } from '@/report/Report';
import { useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { PillButton } from './parts';

const names = { flashcard: 'Flashcard', cloze: 'Cloze' };

const failures = {
  rewriting: 'Memory Lab couldn’t rewrite it. Try again.',
  removing: 'Memory Lab couldn’t remove it. Try again.',
};

/** A card as the AI drafted it: one line, which opens to the card and what can be done with it. All but Edit is saved at once. */
export function DraftedCard({
  noteId,
  note,
  card,
  otherTaken,
  onEdit,
  onReport,
}: {
  noteId: string;
  /** The note's text, which another draft is made from. */
  note: NoteText;
  card: Card;
  /** Whether the note has a card of the other kind too. */
  otherTaken: boolean;
  onEdit(): void;
  onReport(text: string): void;
}) {
  const colors = useColors();
  const aiFetch = useAiFetch();
  const write = useWrite();
  const connectivity = useAiConnectivity();
  const online = connectivity === 'online';
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<keyof typeof failures | null>(null);
  const asking = useRef<AbortController | null>(null);
  useEffect(() => () => asking.current?.abort(), []);

  const kind = card.flashcard ? 'flashcard' : 'cloze';
  const other = kind === 'flashcard' ? 'cloze' : 'flashcard';
  const { flashcard, cloze } = card;
  const parts = flashcard ? [flashcard.front, flashcard.back, flashcard.hint] : [cloze.title, cloze.text];

  const rewrite = async (as: CardKind) => {
    const { signal } = (asking.current = new AbortController());
    setBusy(true);
    setFailed(null);
    const written = await draftCard(aiFetch, { noteId, title: note.title, content: note.content }, as, signal)
      .then((drafted) => !signal.aborted && !!drafted && write((db, userId) => rewriteDraft(db, userId, noteId, drafted)))
      .catch(() => false);
    if (signal.aborted) return;
    setBusy(false);
    if (!written) setFailed('rewriting');
  };
  const remove = () => {
    try {
      write((db, userId) => updateDocument(db, userId, noteId, { [kind]: undefined }));
    } catch {
      setFailed('removing');
    }
  };

  return (
    <View style={styles.draft}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${names[kind]} drafted for revision. ${open ? 'Close' : 'See it'}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.line}
      >
        <ReviseIcon color={colors.secondary} size={18} />
        <Text style={[styles.said, { color: colors.secondary }]}>
          <Text style={[styles.kind, { color: colors.ink }]}>{names[kind]}</Text> drafted for revision
        </Text>
        <Text style={[styles.see, { color: colors.link }]}>{open ? 'Close' : 'See it'}</Text>
        <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={colors.link} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
          <Path d={open ? 'M6 15l6-6 6 6' : 'M9 6l6 6-6 6'} />
        </Svg>
      </Pressable>
      {open && (
        <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
          {flashcard ? (
            <>
              <Markdown text={flashcard.front} style={[styles.front, { color: colors.ink }]} />
              <Markdown text={flashcard.back} style={[styles.back, { color: colors.secondary }]} />
              {flashcard.hint.trim() !== '' && (
                <View style={styles.hint}>
                  <Text style={[styles.back, styles.kind, { color: colors.secondary }]}>Hint</Text>
                  <View style={styles.hintText}>
                    <Markdown text={flashcard.hint} style={[styles.back, { color: colors.secondary }]} />
                  </View>
                </View>
              )}
            </>
          ) : (
            <>
              {cloze.title.trim() !== '' && <Markdown text={cloze.title} style={[styles.front, { color: colors.ink }]} />}
              <Cloze text={cloze.text} blanks="answers" style={[styles.back, { color: colors.ink }]} />
            </>
          )}
          <View style={styles.actions}>
            <PillButton label="Edit" variant="plain" disabled={busy} onPress={onEdit} style={styles.action} />
            <PillButton label="Rewrite" variant="plain" disabled={busy || !online} onPress={() => void rewrite(kind)} style={styles.action} />
            {!otherTaken && (
              <PillButton label={`Make it a ${other}`} variant="plain" disabled={busy || !online} onPress={() => void rewrite(other)} style={styles.action} />
            )}
            <PillButton label="Remove" variant="plain" disabled={busy} onPress={remove} style={styles.action} />
            <ReportButton quiet name="Report card" onPress={() => onReport(parts.filter((part) => part.trim()).join('\n\n'))} style={styles.action} />
          </View>
          {connectivity === 'off' && <AiOff>AI is off, so it can’t rewrite this.</AiOff>}
          {(busy || failed) && (
            <Text accessibilityLiveRegion="polite" style={[styles.said, styles.status, { color: colors.secondary }]}>
              {busy ? 'Rewriting…' : failures[failed!]}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  draft: {
    gap: 4,
  },
  line: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  said: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  kind: {
    fontFamily: fonts.bodyBold,
  },
  see: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  card: {
    gap: 6,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 6,
    borderWidth: 1,
    borderRadius: 14,
  },
  front: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
    lineHeight: 22,
  },
  back: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  hint: {
    flexDirection: 'row',
    gap: 6,
  },
  hintText: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -8,
  },
  action: {
    paddingHorizontal: 8,
  },
  status: {
    flex: 0,
    paddingBottom: 8,
  },
});

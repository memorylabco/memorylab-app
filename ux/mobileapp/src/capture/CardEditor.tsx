import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { TrashIcon } from '@/components/icons';
import { fonts, useColors } from '@/theme';
import {
  appendWords,
  canAddCloze,
  canAddFlashcard,
  cardHasWriting,
  clozeAnswers,
  clozePreview,
  emptyCloze,
  emptyFlashcard,
  makeBlank,
  type Cloze,
  type Flashcard,
} from './draft';
import { DictateButton, DictationBar, onAccent, PillButton } from './parts';
import type { Dictation } from './useDictation';

export type CardKind = 'flashcard' | 'cloze';

type Props = {
  kind: CardKind;
  /** The kinds the user may switch to; one already on the note is left out. */
  kinds: CardKind[];
  flashcard?: Flashcard;
  cloze?: Cloze;
  /** Drafts a card of the kind opened with from the note; given only while the AI may be used. */
  draft?: (kind: CardKind, signal: AbortSignal) => Promise<Flashcard | Cloze | null>;
  dictation: Dictation;
  /** Where dictated words go while this editor is open. */
  onDictationTarget(target: ((text: string) => void) | null): void;
  /** Says whether either card has text, drafted or not, while this editor is open. */
  onWritten?(written: boolean): void;
  onAdd(card: { flashcard: Flashcard } | { cloze: Cloze }): void;
  /** Closes the editor, leaving the card as it was when the editor opened. */
  onDiscard(): void;
  onRemove?(): void;
  saveFailed?: boolean;
};

type Field = 'front' | 'back' | 'hint' | 'title' | 'text';

type Drafting = 'ready' | 'drafting' | 'drafted' | 'kept' | 'failed';

const draftingText: Record<Drafting, string> = {
  ready: 'Tap Redraft to replace this card with a draft from your note.',
  drafting: 'Drafting from your note…',
  drafted: 'Drafted from your note. Edit anything, then add it.',
  kept: 'Kept your edits. Tap Redraft for a new draft.',
  failed: 'Couldn’t draft this card. Write it yourself, or tap Redraft.',
};

const redraftingText: Record<Drafting, string> = {
  ...draftingText,
  drafted: 'Drafted from your note. Tap Discard to keep the card as it was.',
  failed: 'Couldn’t draft this card, so it’s unchanged. Tap Redraft to try again.',
};

export function CardEditor(props: Props) {
  const colors = useColors();
  const [kind, setKind] = useState(props.kind);
  const [flashcard, setFlashcard] = useState(props.flashcard ?? emptyFlashcard);
  const [cloze, setCloze] = useState(props.cloze ?? emptyCloze);
  const [field, setField] = useState<Field>(props.kind === 'flashcard' ? 'front' : 'text');
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const { onDictationTarget } = props;
  const written = (props.kind === 'flashcard' ? props.flashcard : props.cloze) !== undefined;

  const drafted = props.kind;
  const [drafting, setDrafting] = useState<Exclude<Drafting, 'ready'> | null>(null);
  const status = drafting ?? (written && props.draft ? 'ready' : null);
  const pending = useRef<AbortController | null>(null);
  const draft = useRef(props.draft);
  useEffect(() => {
    draft.current = props.draft;
    if (props.draft || !pending.current) return;
    pending.current.abort();
    pending.current = null;
    setDrafting(null);
  });

  const redraft = useCallback(() => {
    if (!draft.current) return;
    pending.current?.abort();
    const controller = (pending.current = new AbortController());
    setDrafting('drafting');
    const settle = (card: Flashcard | Cloze | null) => {
      if (controller.signal.aborted) return;
      pending.current = null;
      if (!card) return setDrafting('failed');
      if (drafted === 'flashcard') setFlashcard(card as Flashcard);
      else setCloze(card as Cloze);
      setDrafting('drafted');
    };
    draft.current(drafted, controller.signal).then(settle, () => settle(null));
  }, [drafted]);

  useEffect(() => {
    if (!written) redraft();
    return () => pending.current?.abort();
  }, [redraft, written]);

  // The user's edit wins over a draft still on its way.
  const edited = useCallback(
    (kind: CardKind) => {
      if (kind !== drafted || !pending.current) return;
      pending.current.abort();
      pending.current = null;
      setDrafting('kept');
    },
    [drafted],
  );
  const editFlashcard = useCallback(
    (change: (card: Flashcard) => Flashcard) => {
      edited('flashcard');
      setFlashcard(change);
    },
    [edited],
  );
  const editCloze = useCallback(
    (change: (card: Cloze) => Cloze) => {
      edited('cloze');
      setCloze(change);
    },
    [edited],
  );

  useEffect(() => {
    onDictationTarget((text) => {
      if (field === 'title' || field === 'text') editCloze((card) => ({ ...card, [field]: appendWords(card[field], text) }));
      else editFlashcard((card) => ({ ...card, [field]: appendWords(card[field], text) }));
    });
  }, [field, onDictationTarget, editCloze, editFlashcard]);
  useEffect(() => () => onDictationTarget(null), [onDictationTarget]);

  const { onWritten } = props;
  const hasWriting = cardHasWriting(flashcard, cloze);
  useEffect(() => onWritten?.(hasWriting), [onWritten, hasWriting]);
  useEffect(() => () => onWritten?.(false), [onWritten]);

  const switchTo = (next: CardKind) => {
    setKind(next);
    setField(next === 'flashcard' ? 'front' : 'text');
  };

  const ready = kind === 'flashcard' ? canAddFlashcard(flashcard) : canAddCloze(cloze);
  const blanks = clozeAnswers(cloze.text).length;

  const input = (label: string, name: Field, value: string, onChange: (text: string) => void, height = 84) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.secondary }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        multiline
        value={value}
        onChangeText={onChange}
        onFocus={() => setField(name)}
        onSelectionChange={name === 'text' ? (event) => setSelection(event.nativeEvent.selection) : undefined}
        style={[
          styles.input,
          { height, color: colors.ink, backgroundColor: colors.card, borderColor: field === name ? colors.ink : colors.border },
        ]}
      />
    </View>
  );

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderColor: colors.border }]}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
          {written ? 'Edit card' : 'New card'}
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {props.saveFailed && (
          <Text accessibilityRole="alert" style={[styles.saveFailed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            Memory Lab couldn’t save this card. Try again.
          </Text>
        )}
        {props.kinds.length > 1 && (
          <View accessibilityRole="tablist" accessibilityLabel="Card type" style={[styles.tabs, { backgroundColor: colors.border }]}>
            {props.kinds.map((option) => (
              <Pressable
                key={option}
                accessibilityRole="tab"
                accessibilityState={{ selected: option === kind }}
                onPress={() => switchTo(option)}
                style={[styles.tab, option === kind && { backgroundColor: colors.card }]}
              >
                <Text style={[styles.tabText, { color: option === kind ? colors.ink : colors.secondary }]}>
                  {option === 'flashcard' ? 'Flashcard' : 'Cloze'}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        {status && kind === drafted && (
          <View style={[styles.drafting, { backgroundColor: colors.accentTint, borderColor: colors.border }]}>
            <Text style={[styles.badge, { color: onAccent, backgroundColor: colors.accent }]}>AI</Text>
            <Text accessibilityLiveRegion="polite" style={[styles.draftingText, { color: colors.ink }]}>
              {(written ? redraftingText : draftingText)[status]}
            </Text>
            {props.draft && <PillButton label="Redraft" variant="outline" disabled={status === 'drafting'} onPress={redraft} />}
          </View>
        )}
        {kind === 'flashcard' ? (
          <>
            {input('Front', 'front', flashcard.front, (front) => editFlashcard((card) => ({ ...card, front })))}
            {input('Back', 'back', flashcard.back, (back) => editFlashcard((card) => ({ ...card, back })), 108)}
            {input('Hint (optional)', 'hint', flashcard.hint, (hint) => editFlashcard((card) => ({ ...card, hint })), 52)}
          </>
        ) : (
          <>
            {input('Title (optional)', 'title', cloze.title, (title) => editCloze((card) => ({ ...card, title })), 52)}
            {input('Cloze text', 'text', cloze.text, (text) => editCloze((card) => ({ ...card, text })), 120)}
            <View style={styles.blankRow}>
              <Text style={[styles.help, { color: colors.secondary }]}>Select words and tap Make blank.</Text>
              <Text style={[styles.help, { color: colors.secondary }]}>
                {blanks} {blanks === 1 ? 'blank' : 'blanks'} so far.
              </Text>
            </View>
            <PillButton
              label="Make blank"
              disabled={selection.start >= selection.end}
              onPress={() => {
                editCloze((card) => ({ ...card, text: makeBlank(card.text, selection) }));
                setSelection({ start: 0, end: 0 });
              }}
              style={styles.makeBlank}
            />
            {blanks > 0 && (
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.secondary }]}>Preview</Text>
                <Text style={[styles.preview, { color: colors.ink, backgroundColor: colors.card, borderColor: colors.border }]}>
                  {clozePreview(cloze.text)}
                </Text>
              </View>
            )}
          </>
        )}
        {written && props.onRemove && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove card"
            accessibilityState={{ disabled: props.dictation.listening }}
            disabled={props.dictation.listening}
            onPress={props.onRemove}
            style={[
              styles.remove,
              { backgroundColor: colors.dangerTint, borderColor: colors.dangerBorder },
              props.dictation.listening && styles.disabled,
            ]}
          >
            <TrashIcon color={colors.danger} />
            <Text style={[styles.removeText, { color: colors.danger }]}>Remove card</Text>
          </Pressable>
        )}
      </ScrollView>
      <DictationBar dictation={props.dictation} />
      <View style={[styles.footer, { borderColor: colors.border }]}>
        <DictateButton dictation={props.dictation} />
        <View style={styles.spacer} />
        <PillButton label="Discard" variant="outline" disabled={props.dictation.listening} onPress={props.onDiscard} />
        <PillButton
          label={written ? 'Done' : 'Add card'}
          disabled={!ready || props.dictation.listening}
          onPress={() => props.onAdd(kind === 'flashcard' ? { flashcard } : { cloze })}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingVertical: 14,
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heading: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  body: {
    padding: 20,
    gap: 14,
  },
  tabs: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: 14,
  },
  tab: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  field: {
    gap: 6,
  },
  saveFailed: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
  },
  drafting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  badge: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  draftingText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
  input: {
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 12,
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 23,
    textAlignVertical: 'top',
  },
  blankRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  help: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  makeBlank: {
    alignSelf: 'flex-start',
  },
  remove: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 16,
  },
  removeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  disabled: {
    opacity: 0.4,
  },
  preview: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 12,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 26,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  spacer: {
    flex: 1,
  },
});

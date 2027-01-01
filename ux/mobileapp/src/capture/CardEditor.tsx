import { clozeAnswers } from '@memorylab/core';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { readingColumn } from '@/components/column';
import { TrashIcon } from '@/components/icons';
import { barText, useLargeText } from '@/components/largeText';
import { largestScale, Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';
import {
  appendWords,
  canAddCloze,
  canAddFlashcard,
  clozePreview,
  emptyCloze,
  emptyFlashcard,
  makeBlank,
  type CardKind,
  type CardWriting,
  type Cloze,
  type Flashcard,
} from './draft';
import { LeftUnsaved } from './LeftUnsaved';
import { DictateButton, DictationBar, PillButton } from './parts';
import type { Dictation } from './useDictation';

type Props = {
  kind: CardKind;
  /** The kinds the user may switch to; one already on the note is left out. */
  kinds: CardKind[];
  flashcard?: Flashcard;
  cloze?: Cloze;
  /** What the editor held when it was left, which it opens with. */
  left?: CardWriting | null;
  /** The kinds it was left with changes to that another device has changed since. */
  clashes?: CardKind[];
  /** Whether it holds changes it was left with, which aren't saved. */
  unsaved?: boolean;
  dictation: Dictation;
  /** Where dictated words go while this editor is open. */
  onDictationTarget(target: ((text: string) => void) | null): void;
  /** Called with what the editor holds as it opens and each time that changes. */
  onWriting(writing: CardWriting): void;
  onAdd(card: { flashcard: Flashcard } | { cloze: Cloze }): void;
  /** Closes the editor, leaving the card as it was when the editor opened. */
  onDiscard(): void;
  onRemove?(kind: CardKind): void;
  saveFailed?: boolean;
};

type Field = 'front' | 'back' | 'hint' | 'title' | 'text';

export function CardEditor(props: Props) {
  const colors = useColors();
  const large = useLargeText();
  const { left } = props;
  const [kind, setKind] = useState(left?.kind ?? props.kind);
  const [flashcard, setFlashcard] = useState(left?.flashcard ?? props.flashcard ?? emptyFlashcard);
  const [cloze, setCloze] = useState(left?.cloze ?? props.cloze ?? emptyCloze);
  const [field, setField] = useState<Field>(kind === 'flashcard' ? 'front' : 'text');
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const { onDictationTarget } = props;
  const written = props[kind] !== undefined;
  const changedElsewhere = props.clashes?.includes(kind) ?? false;

  useEffect(() => {
    onDictationTarget((text) => {
      if (field === 'title' || field === 'text') setCloze((card) => ({ ...card, [field]: appendWords(card[field], text) }));
      else setFlashcard((card) => ({ ...card, [field]: appendWords(card[field], text) }));
    });
  }, [field, onDictationTarget]);
  useEffect(() => () => onDictationTarget(null), [onDictationTarget]);

  const { onWriting } = props;
  useEffect(() => onWriting({ kind, flashcard, cloze }), [onWriting, kind, flashcard, cloze]);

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
        maxFontSizeMultiplier={largestScale(styles.input)}
        value={value}
        onChangeText={onChange}
        onFocus={() => setField(name)}
        onSelectionChange={name === 'text' ? (event) => setSelection(event.nativeEvent.selection) : undefined}
        style={[
          styles.input,
          large ? { minHeight: height } : { height },
          { color: colors.ink, backgroundColor: colors.card, borderColor: field === name ? colors.ink : colors.border },
        ]}
      />
    </View>
  );

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderColor: colors.border }]}>
        <Text {...barText} accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
          {written ? 'Edit card' : 'New card'}
        </Text>
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {(changedElsewhere || props.unsaved) && <LeftUnsaved changedElsewhere={changedElsewhere} to="card" />}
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
                <Text {...barText} style={[styles.tabText, { color: option === kind ? colors.ink : colors.secondary }]}>
                  {option === 'flashcard' ? 'Flashcard' : 'Cloze'}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        {kind === 'flashcard' ? (
          <>
            {input('Front', 'front', flashcard.front, (front) => setFlashcard((card) => ({ ...card, front })))}
            {input('Back', 'back', flashcard.back, (back) => setFlashcard((card) => ({ ...card, back })), 108)}
            {input('Hint (optional)', 'hint', flashcard.hint, (hint) => setFlashcard((card) => ({ ...card, hint })), 52)}
          </>
        ) : (
          <>
            {input('Title (optional)', 'title', cloze.title, (title) => setCloze((card) => ({ ...card, title })), 52)}
            {input('Cloze text', 'text', cloze.text, (text) => setCloze((card) => ({ ...card, text })), 120)}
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
                setCloze((card) => ({ ...card, text: makeBlank(card.text, selection) }));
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
            onPress={() => props.onRemove?.(kind)}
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
        <View style={styles.finish}>
          <PillButton
            {...barText}
            label="Discard"
            variant="outline"
            disabled={props.dictation.listening}
            onPress={props.onDiscard}
          />
          <PillButton
            {...barText}
            label={written ? 'Done' : 'Add card'}
            disabled={!ready || props.dictation.listening}
            onPress={() => props.onAdd(kind === 'flashcard' ? { flashcard } : { cloze })}
          />
        </View>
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
  scroll: {
    flex: 1,
  },
  body: {
    ...readingColumn,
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
    minHeight: 38,
    paddingVertical: 6,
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
    minHeight: 52,
    paddingVertical: 8,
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
    ...readingColumn,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  finish: {
    flexDirection: 'row',
    gap: 8,
    marginLeft: 'auto',
  },
});

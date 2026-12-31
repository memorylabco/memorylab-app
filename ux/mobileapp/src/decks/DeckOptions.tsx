import { deckColor, type ContentDocument } from '@memorylab/core';
import type { DeckNotes } from '@memorylab/storage';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Choices, type Choice } from '@/components/Choices';
import { ArchiveIcon, ChevronIcon, FolderIcon, PencilIcon, TrashIcon } from '@/components/icons';
import { stacked, useLargeText } from '@/components/largeText';
import { sayArchived } from '@/components/Message';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { archiveDeck, colorDeck, deleteDeck, moveDeck, plural, renameDeck } from './library';
import { TopicPicker } from './TopicPicker';
import { Button, ColourPicker, Swatch } from './ui';

type Props = {
  deck: ContentDocument;
  topic: string | undefined;
  notes: number;
  onClose(): void;
  onDeleted(): void;
};

export function DeckOptions({ deck, topic, notes, onClose, onDeleted }: Props) {
  const colors = useColors();
  const large = useLargeText();
  const write = useWrite();
  const [view, setView] = useState<'menu' | 'rename' | 'move' | 'delete'>('menu');
  const [name, setName] = useState(String(deck.title ?? ''));
  const title = String(deck.title ?? '');
  const color = deckColor(deck);
  const archived = deck.isArchived === true;
  const archiving = archived
    ? { label: 'Unarchive deck', hint: 'Its notes come up for revision again' }
    : { label: 'Archive deck', hint: 'Pauses its revision; notes are kept' };

  const rename = () => {
    write(renameDeck(deck.id, name.trim()));
    onClose();
  };
  const move = (topicId: string | null) => {
    write(moveDeck(deck.id, topicId));
    onClose();
  };
  const toggleArchive = () => {
    write(archiveDeck(deck.id, !archived));
    if (!archived) sayArchived(title, () => write(archiveDeck(deck.id, false)), 'It won’t come up in revision.');
    onClose();
  };
  const remove = (itsNotes: DeckNotes) => {
    write(deleteDeck(deck.id, itsNotes));
    onDeleted();
  };

  if (view === 'move') {
    return (
      <Modal visible animationType="slide" onRequestClose={() => setView('menu')}>
        <TopicPicker
          current={typeof deck.topicId === 'string' ? deck.topicId : null}
          deck={{ title, color }}
          onPick={move}
          onCancel={() => setView('menu')}
        />
      </Modal>
    );
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={view === 'menu' ? onClose : () => setView('menu')}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close deck options"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        />
        {view === 'delete' ? (
          <View style={styles.centre} pointerEvents="box-none">
            <DeleteDeck
              title={title}
              notes={notes}
              onDelete={remove}
              onArchive={archived ? undefined : toggleArchive}
              onCancel={() => setView('menu')}
            />
          </View>
        ) : (
          <SafeAreaView
            edges={['bottom']}
            accessibilityLabel="Deck options"
            style={[styles.sheet, { backgroundColor: colors.card }]}
          >
            <View style={[styles.handle, { backgroundColor: colors.sheetHandle }]} />
            <ScrollView style={styles.scroll} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
              <View style={[styles.summary, large && stacked]}>
                <Swatch color={color} size={40} radius={12} />
                <View style={[styles.summaryText, !large && styles.flex]}>
                  <Text style={[styles.summaryTitle, { color: colors.ink }]}>{title}</Text>
                  <Text style={[styles.meta, { color: colors.secondary }]}>
                    {[topic, plural(notes, 'note')].filter(Boolean).join(' · ')}
                  </Text>
                </View>
              </View>

              {view === 'rename' ? (
                <View style={styles.rename}>
                  <Text style={[styles.fieldLabel, { color: colors.onChip }]}>Deck name</Text>
                  <TextField
                    accessibilityLabel="Deck name"
                    autoFocus
                    value={name}
                    onChangeText={setName}
                    onSubmitEditing={name.trim() ? rename : undefined}
                    returnKeyType="done"
                    style={[styles.input, { color: colors.ink, borderColor: colors.ink }]}
                  />
                  <View style={[styles.renameButtons, large && styles.stackedButtons]}>
                    <Button label="Cancel" variant="outline" onPress={() => setView('menu')} style={!large && styles.flex} />
                    <Button label="Save" variant="accent" disabled={!name.trim()} onPress={rename} style={!large && styles.flex} />
                  </View>
                </View>
              ) : (
                <>
                  <View style={[styles.colours, { backgroundColor: colors.background }]}>
                    <ColourPicker value={color} onChange={(hex) => write(colorDeck(deck.id, hex))} />
                  </View>

                  <View style={[styles.group, { borderColor: colors.border }]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Rename deck"
                      onPress={() => setView('rename')}
                      style={[styles.item, { backgroundColor: colors.card }]}
                    >
                      <PencilIcon color={colors.ink} />
                      <Text style={[styles.itemLabel, styles.flex, { color: colors.ink }]}>Rename deck</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Move to topic: ${topic ?? 'No topic'}`}
                      onPress={() => setView('move')}
                      style={[styles.item, { backgroundColor: colors.card, borderTopColor: colors.divider, borderTopWidth: 1 }]}
                    >
                      <FolderIcon color={colors.ink} />
                      <View style={[styles.flex, styles.itemPair, large && stacked]}>
                        <Text style={[styles.itemLabel, !large && styles.flex, { color: colors.ink }]}>Move to topic</Text>
                        <Text style={[styles.itemValue, { color: colors.secondary }]}>{topic ?? 'No topic'}</Text>
                      </View>
                      <ChevronIcon color={colors.secondary} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={archiving.label}
                      accessibilityHint={archiving.hint}
                      onPress={toggleArchive}
                      style={[styles.item, { backgroundColor: colors.card, borderTopColor: colors.divider, borderTopWidth: 1 }]}
                    >
                      <ArchiveIcon color={colors.ink} />
                      <View style={styles.itemText}>
                        <Text style={[styles.itemTitle, { color: colors.ink }]}>{archiving.label}</Text>
                        <Text style={[styles.itemHint, { color: colors.secondary }]}>{archiving.hint}</Text>
                      </View>
                    </Pressable>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Delete deck…"
                    onPress={() => setView('delete')}
                    style={[styles.item, styles.delete, { backgroundColor: colors.dangerTint, borderColor: colors.dangerBorder }]}
                  >
                    <TrashIcon color={colors.danger} />
                    <Text style={[styles.deleteLabel, { color: colors.danger }]}>Delete deck…</Text>
                  </Pressable>
                </>
              )}
            </ScrollView>
          </SafeAreaView>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

type DeleteProps = {
  title: string;
  notes: number;
  onDelete(notes: DeckNotes): void;
  /** Left out for a deck already archived. */
  onArchive?(): void;
  onCancel(): void;
};

const noteChoices: Choice<DeckNotes>[] = [
  { value: 'keep', label: 'Keep them', description: 'They move to Ungrouped, with their cards and revision dates.' },
  { value: 'delete', label: 'Delete them too', description: 'The notes and their cards are deleted on every device.' },
];

function DeleteDeck({ title, notes, onDelete, onArchive, onCancel }: DeleteProps) {
  const colors = useColors();
  const [chosen, setChosen] = useState<DeckNotes>('keep');
  const [failed, setFailed] = useState<'delete' | 'archive'>();
  const itsNotes = notes > 0 ? chosen : 'keep';

  const attempt = (action: 'delete' | 'archive', change: () => void) => {
    try {
      change();
    } catch {
      setFailed(action);
    }
  };

  return (
    <View accessibilityRole="alert" style={[styles.alert, { backgroundColor: colors.card }]}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.sheetBody}>
        <View style={[styles.alertIcon, { backgroundColor: colors.dangerTint }]}>
          <TrashIcon color={colors.danger} size={24} />
        </View>
        <Text accessibilityRole="header" style={[styles.alertTitle, { color: colors.ink }]}>
          Delete “{title}”?
        </Text>
        {failed && (
          <Text accessibilityRole="alert" style={[styles.failed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            {`Memory Lab couldn’t ${failed} this deck. Nothing was changed. Try again.`}
          </Text>
        )}
        <Text style={[styles.alertBody, { color: colors.onChip }]}>
          {notes > 0 ? `What happens to its ${plural(notes, 'note')}?` : 'It has no notes.'}
        </Text>
        {notes > 0 && <Choices label="Its notes" choices={noteChoices} chosen={chosen} onChoose={setChosen} />}
        {onArchive && (
          <Text style={[styles.meta, styles.hint, { color: colors.secondary }]}>
            To keep the deck but stop revising it, archive it instead.
          </Text>
        )}
      </ScrollView>
      <View style={styles.alertButtons}>
        <Button label={itsNotes === 'delete' ? 'Delete deck and notes' : 'Delete deck'} variant="danger" onPress={() => attempt('delete', () => onDelete(itsNotes))} />
        {onArchive && <Button label="Archive instead" variant="outline" onPress={() => attempt('archive', onArchive)} />}
        <Button label="Cancel" variant="outline" onPress={onCancel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 14,
    maxHeight: '90%',
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  sheetBody: {
    gap: 14,
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 4,
    paddingBottom: 6,
  },
  summaryText: {
    gap: 1,
  },
  summaryTitle: {
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  meta: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  colours: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  group: {
    borderWidth: 1,
    borderRadius: 18,
    overflow: 'hidden',
  },
  item: {
    minHeight: 56,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
  },
  itemLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  itemPair: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemText: {
    flex: 1,
    gap: 1,
  },
  itemTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  itemHint: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  itemValue: {
    fontFamily: fonts.body,
    fontSize: 14,
  },
  delete: {
    borderWidth: 1,
    borderRadius: 18,
  },
  deleteLabel: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  rename: {
    gap: 8,
  },
  fieldLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
  input: {
    minHeight: 48,
    borderWidth: 2,
    borderRadius: 14,
    paddingHorizontal: 12,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  renameButtons: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 6,
  },
  stackedButtons: {
    flexDirection: 'column',
  },
  centre: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 48,
  },
  alert: {
    borderRadius: 28,
    padding: 24,
    gap: 14,
    maxWidth: 420,
    maxHeight: '100%',
    width: '100%',
    alignSelf: 'center',
  },
  alertIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertTitle: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
  },
  alertBody: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 23,
  },
  failed: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
  },
  hint: {
    lineHeight: 18,
  },
  alertButtons: {
    gap: 10,
    paddingTop: 6,
  },
});

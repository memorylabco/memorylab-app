import { deckColor, type ContentDocument } from '@memorylab/core';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArchiveIcon, ChevronIcon, FolderIcon, PencilIcon, TrashIcon } from '@/components/icons';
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
    onClose();
  };
  const remove = () => {
    write(deleteDeck(deck.id));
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
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close deck options"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        />
        {view === 'delete' ? (
          <View style={styles.centre} pointerEvents="box-none">
            <View accessibilityRole="alert" style={[styles.alert, { backgroundColor: colors.card }]}>
              <View style={[styles.alertIcon, { backgroundColor: colors.dangerTint }]}>
                <TrashIcon color={colors.danger} size={24} />
              </View>
              <Text accessibilityRole="header" style={[styles.alertTitle, { color: colors.ink }]}>
                Delete “{title}”?
              </Text>
              <Text style={[styles.alertBody, { color: colors.onChip }]}>
                The deck goes away, but nothing you wrote does. Its{' '}
                <Text style={styles.strong}>{plural(notes, 'note')}</Text> and their cards move to{' '}
                <Text style={styles.strong}>Ungrouped</Text> and stay on your revision schedule.
              </Text>
              <View style={styles.alertButtons}>
                <Button label="Delete deck" variant="danger" onPress={remove} />
                <Button label="Cancel" variant="outline" onPress={() => setView('menu')} />
              </View>
            </View>
          </View>
        ) : (
          <SafeAreaView
            edges={['bottom']}
            accessibilityLabel="Deck options"
            style={[styles.sheet, { backgroundColor: colors.card }]}
          >
            <View style={[styles.handle, { backgroundColor: colors.sheetHandle }]} />
            <View style={styles.summary}>
              <Swatch color={color} size={40} radius={12} />
              <View style={styles.summaryText}>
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
                <View style={styles.renameButtons}>
                  <Button label="Cancel" variant="outline" onPress={() => setView('menu')} style={styles.flex} />
                  <Button label="Save" variant="accent" disabled={!name.trim()} onPress={rename} style={styles.flex} />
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
                    <Text style={[styles.itemLabel, { color: colors.ink }]}>Rename deck</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Move to topic: ${topic ?? 'No topic'}`}
                    onPress={() => setView('move')}
                    style={[styles.item, { backgroundColor: colors.card, borderTopColor: colors.divider, borderTopWidth: 1 }]}
                  >
                    <FolderIcon color={colors.ink} />
                    <Text style={[styles.itemLabel, { color: colors.ink }]}>Move to topic</Text>
                    <Text style={[styles.itemValue, { color: colors.secondary }]}>{topic ?? 'No topic'}</Text>
                    <ChevronIcon color={colors.secondary} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={archiving.label}
                    accessibilityHint={archiving.hint}
                    onPress={toggleArchive}
                    style={[styles.item, styles.tallItem, { backgroundColor: colors.card, borderTopColor: colors.divider, borderTopWidth: 1 }]}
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
          </SafeAreaView>
        )}
      </KeyboardAvoidingView>
    </Modal>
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
    flex: 1,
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
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
  },
  itemLabel: {
    flex: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  tallItem: {
    height: undefined,
    minHeight: 56,
    paddingVertical: 8,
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
    height: 48,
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
  centre: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  alert: {
    borderRadius: 28,
    padding: 24,
    gap: 14,
    maxWidth: 420,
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
  strong: {
    fontFamily: fonts.bodyBold,
  },
  alertButtons: {
    gap: 10,
    paddingTop: 6,
  },
});

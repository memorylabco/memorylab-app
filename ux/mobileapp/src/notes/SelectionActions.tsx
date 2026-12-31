import { archiveNotes, decks, deleteNotes, moveNotes, tagNotes, tags, unarchiveNotes, type Database } from '@memorylab/storage';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ArchiveIcon, CloseIcon, FolderIcon, TagIcon, TrashIcon } from '@/components/icons';
import { barText } from '@/components/largeText';
import { Notices } from '@/components/Notices';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { plural } from '@/decks/library';
import { Button, Swatch } from '@/decks/ui';
import { useContent, useWrite, type Change } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { forgetWriting, notePlace } from '@/writing/keptWriting';
import { ungrouped } from './notes';

/** What an action came to: a failure, or what it did, which Undo takes back where there is one. */
export type Said = { text: string; failed?: boolean; undo?: string[] };

type Action = 'tag' | 'move' | 'archive' | 'delete';

const notes = (count: number) => plural(count, 'note');

const sameNotes = (a: string[], b: string[]) => a.length === b.length && new Set([...a, ...b]).size === a.length;

type Props = {
  /** The notes selected, or null while not selecting. */
  ids: string[] | null;
  said: Said | undefined;
  onSaid(said: Said | undefined): void;
  /** Ends selecting, once an action has changed the notes. */
  onDone(): void;
};

/** Tag, Move, Archive and Delete for the notes selected, each one write that changes all of them or none, and what the last one did. */
export function SelectionActions({ ids, said, onSaid, onDone }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const write = useWrite();
  // With the notes it asks about, as a sync can change which are selected under it.
  const [asking, setAsking] = useState<{ kind: 'tag' | 'move' | 'delete'; ids: string[] }>();
  const asked = asking && ids && sameNotes(asking.ids, ids) ? asking : undefined;
  const overtaken = asking !== undefined && asked === undefined;
  useEffect(() => {
    if (!overtaken) return;
    setAsking(undefined);
    onSaid({ text: 'The notes selected have changed, so nothing was done.' });
  }, [overtaken]);
  if (!ids && !said) return null;

  const run = (action: Action, change: Change<string[]>, done: (changed: string[]) => Said) => {
    setAsking(undefined);
    try {
      onSaid(done(write(change)));
      onDone();
    } catch {
      onSaid({ text: `Memory Lab couldn’t ${action} those notes. Nothing was changed. Try again.`, failed: true });
    }
  };
  const undo = (archived: string[]) => {
    try {
      write((db, userId) => unarchiveNotes(db, userId, archived));
      onSaid(undefined);
    } catch {
      onSaid({ text: 'Memory Lab couldn’t bring those notes back. Try again.', failed: true, undo: archived });
    }
  };

  const none = !ids?.length;
  const ask = (kind: 'tag' | 'move' | 'delete') => {
    onSaid(undefined);
    setAsking({ kind, ids: ids ?? [] });
  };
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12), backgroundColor: colors.background, borderColor: colors.border }]}>
      {said && (
        <Notices>
          <View style={[styles.said, { backgroundColor: said.failed ? colors.accentTint : colors.chip }]}>
            <Text
              accessibilityRole={said.failed ? 'alert' : undefined}
              accessibilityLiveRegion="polite"
              style={[styles.saidText, { color: colors.ink }]}
            >
              {said.text}
            </Text>
            {said.undo && (
              <Pressable accessibilityRole="button" onPress={() => undo(said.undo!)} hitSlop={12}>
                <Text style={[styles.undo, { color: colors.link }]}>Undo</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={() => onSaid(undefined)} hitSlop={12}>
              <CloseIcon color={colors.secondary} size={18} />
            </Pressable>
          </View>
        </Notices>
      )}
      {ids && (
        <View style={styles.actions}>
          <ActionButton label="Tag" disabled={none} onPress={() => ask('tag')} icon={<TagIcon color={colors.ink} />} />
          <ActionButton label="Move" disabled={none} onPress={() => ask('move')} icon={<FolderIcon color={colors.ink} />} />
          <ActionButton
            label="Archive"
            disabled={none}
            onPress={() =>
              run(
                'archive',
                (db, userId) => archiveNotes(db, userId, ids),
                (changed) => ({ text: `${notes(changed.length)} archived.`, undo: changed }),
              )
            }
            icon={<ArchiveIcon color={colors.ink} />}
          />
          <ActionButton label="Delete" disabled={none} danger onPress={() => ask('delete')} icon={<TrashIcon color={colors.danger} />} />
        </View>
      )}

      {asked?.kind === 'tag' && (
        <PickTag
          count={asked.ids.length}
          onPick={(tag) =>
            run(
              'tag',
              (db, userId) => tagNotes(db, userId, asked.ids, tag),
              (changed) => ({ text: changed.length ? `${notes(changed.length)} tagged #${tag}.` : `Every note selected has #${tag}.` }),
            )
          }
          onCancel={() => setAsking(undefined)}
        />
      )}
      {asked?.kind === 'move' && (
        <PickDeck
          count={asked.ids.length}
          onPick={(deck) =>
            run(
              'move',
              (db, userId) => moveNotes(db, userId, asked.ids, deck.id),
              (changed) => ({ text: changed.length ? `${notes(changed.length)} moved to ${deck.title}.` : `Every note selected is in ${deck.title}.` }),
            )
          }
          onCancel={() => setAsking(undefined)}
        />
      )}
      {asked?.kind === 'delete' && (
        <ConfirmDialog
          icon={<TrashIcon color={colors.danger} size={24} />}
          title={`Delete ${notes(asked.ids.length)}?`}
          message={`${asked.ids.length === 1 ? 'It and its cards are' : 'They and their cards are'} deleted from every device, and can’t be brought back.`}
          confirm={`Delete ${notes(asked.ids.length)}`}
          cancel={asked.ids.length === 1 ? 'Keep note' : 'Keep notes'}
          onConfirm={() =>
            run(
              'delete',
              (db, userId) =>
                db.transaction((tx) => {
                  const deleted = deleteNotes(tx, userId, asked.ids);
                  for (const id of deleted) forgetWriting(tx, userId, notePlace(id));
                  return deleted;
                }),
              (changed) => ({ text: `${notes(changed.length)} deleted.` }),
            )
          }
          onCancel={() => setAsking(undefined)}
        />
      )}
    </View>
  );
}

type ActionProps = { label: string; icon: ReactNode; disabled: boolean; danger?: boolean; onPress(): void };

function ActionButton({ label, icon, disabled, danger, onPress }: ActionProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, disabled && styles.off]}
    >
      {icon}
      <Text {...barText} style={[styles.actionLabel, { color: danger ? colors.danger : colors.ink }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function Sheet({ title, onCancel, children }: { title: string; onCancel(): void; children: ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onCancel}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        />
        <View style={[styles.sheet, { backgroundColor: colors.card, paddingBottom: Math.max(insets.bottom, 20) }]}>
          <Text accessibilityRole="header" style={[styles.sheetTitle, { color: colors.ink }]}>
            {title}
          </Text>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type PickProps<T> = { count: number; onPick(picked: T): void; onCancel(): void };

function Option({ label, name, icon, first, onPress }: { label: string; name: string; icon?: ReactNode; first: boolean; onPress(): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={onPress}
      style={[styles.option, !first && { borderTopWidth: 1, borderTopColor: colors.divider }]}
    >
      {icon}
      <Text style={[styles.optionLabel, { color: colors.ink }]}>{label}</Text>
    </Pressable>
  );
}

function PickTag({ count, onPick, onCancel }: PickProps<string>) {
  const colors = useColors();
  const known = useContent(tags);
  const [typed, setTyped] = useState('');
  const tag = typed.trim();
  const shown = known.filter((each) => each.toLocaleLowerCase().includes(tag.toLocaleLowerCase()));
  return (
    <Sheet title={`Tag ${notes(count)}`} onCancel={onCancel}>
      <TextField
        accessibilityLabel="New tag"
        placeholder={known.length ? 'Find or type a tag' : 'Type a tag'}
        placeholderTextColor={colors.secondary}
        autoCapitalize="none"
        returnKeyType="done"
        value={typed}
        onChangeText={setTyped}
        onSubmitEditing={tag ? () => onPick(tag) : undefined}
        style={[styles.input, { color: colors.ink, borderColor: colors.border }]}
      />
      {tag !== '' && !known.includes(tag) && <Button label="Add tag" variant="accent" onPress={() => onPick(tag)} />}
      {shown.length > 0 && (
        <View style={[styles.options, { borderColor: colors.border }]}>
          {shown.map((each, index) => (
            <Option key={each} label={`#${each}`} name={`Add tag ${each}`} first={index === 0} onPress={() => onPick(each)} />
          ))}
        </View>
      )}
    </Sheet>
  );
}

type DeckChoice = { id: string | null; title: string; color?: string };

const deckChoices = (db: Database, userId: string): DeckChoice[] => [
  { id: null, title: ungrouped },
  ...decks(db, userId)
    .map((deck) => ({
      id: deck.id,
      title: (typeof deck.title === 'string' && deck.title) || 'Untitled deck',
      color: typeof deck.customization?.color === 'string' ? deck.customization.color : undefined,
    }))
    .sort((a, b) => a.title.localeCompare(b.title)),
];

function PickDeck({ count, onPick, onCancel }: PickProps<DeckChoice>) {
  const colors = useColors();
  const choices = useContent(deckChoices);
  return (
    <Sheet title={`Move ${notes(count)}`} onCancel={onCancel}>
      <View style={[styles.options, { borderColor: colors.border }]}>
        {choices.map((deck, index) => (
          <Option
            key={deck.id ?? 'ungrouped'}
            label={deck.title}
            name={`Move to ${deck.title}`}
            icon={<Swatch color={deck.color} size={24} radius={8} />}
            first={index === 0}
            onPress={() => onPick(deck)}
          />
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    paddingHorizontal: 12,
    gap: 8,
    maxHeight: '50%',
  },
  said: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 12,
  },
  saidText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  undo: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  actions: {
    flexDirection: 'row',
  },
  action: {
    flex: 1,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  actionLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  off: {
    opacity: 0.4,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 22,
    paddingHorizontal: 20,
    gap: 14,
    maxHeight: '85%',
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  sheetTitle: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  sheetBody: {
    gap: 12,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  options: {
    borderWidth: 1,
    borderRadius: 18,
    overflow: 'hidden',
  },
  option: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  optionLabel: {
    flex: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
});

import { foldedTag, type ListedTag } from '@memorylab/core';
import { removeTag, renameTag, tagList, type TagChange } from '@memorylab/storage';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { cardRow, placeOf, type Place } from '@/components/cardRow';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { readingColumn } from '@/components/column';
import { goBack } from '@/components/goBack';
import { BackIcon, PencilIcon, SearchIcon, TrashIcon } from '@/components/icons';
import { Notices } from '@/components/Notices';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { plural } from '@/decks/library';
import { Button } from '@/decks/ui';
import { useContent, useWrite, type Change } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

type Open = { kind: 'rename' | 'remove'; key: string; name: string };

const gone = (name: string) => `No note has #${name} any more, so nothing was changed.`;

export default function TagsScreen() {
  const colors = useColors();
  const router = useRouter();
  const write = useWrite();
  const tags = useContent(tagList);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Open>();
  const [problem, setProblem] = useState<string>();

  const openTag = open && tags.find((tag) => foldedTag(tag.name) === open.key);
  // A sync can take away the tag being renamed or removed.
  if (open && !openTag) {
    setOpen(undefined);
    setProblem(gone(open.name));
  }

  const start = (kind: Open['kind'], { name }: ListedTag) => {
    setProblem(undefined);
    setOpen({ kind, key: foldedTag(name), name });
  };
  const change = (action: 'rename' | 'merge' | 'remove', { name }: ListedTag, made: Change<TagChange>) => {
    setOpen(undefined);
    try {
      if (write(made).gone) setProblem(gone(name));
    } catch {
      setProblem(`Memory Lab couldn’t ${action} #${name}. Nothing was changed. Try again.`);
    }
  };

  const typed = foldedTag(query.trim());
  const shown = tags.filter((tag) => foldedTag(tag.name).includes(typed));

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to all notes" onPress={() => goBack(router, '/all-notes')} style={styles.navButton}>
          <BackIcon color={colors.ink} />
        </Pressable>
      </View>
      {problem && (
        // Outside the list, to be in view wherever that is scrolled to.
        <Notices>
          <View style={readingColumn}>
            <Text accessibilityRole="alert" style={[styles.problem, { color: colors.ink, backgroundColor: colors.accentTint }]}>
              {problem}
            </Text>
          </View>
        </Notices>
      )}
      <FlatList
        testID="tags"
        data={shown}
        keyExtractor={(tag) => foldedTag(tag.name)}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item, index }) => (
          <TagRow tag={item} place={placeOf(index, shown.length)} onRename={() => start('rename', item)} onRemove={() => start('remove', item)} />
        )}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
              Tags
            </Text>
            <Text style={[styles.message, { color: colors.secondary }]}>Renaming or removing a tag changes it on every note.</Text>
            <View style={[styles.find, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <SearchIcon color={colors.secondary} size={18} />
              <TextField
                accessibilityLabel="Find a tag"
                placeholder="Find a tag"
                placeholderTextColor={colors.secondary}
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="while-editing"
                value={query}
                onChangeText={setQuery}
                style={[styles.findInput, { color: colors.ink }]}
              />
            </View>
          </View>
        }
        ListEmptyComponent={<Text style={[styles.message, { color: colors.secondary }]}>{tags.length ? 'No tags match.' : 'No tags yet.'}</Text>}
        contentContainerStyle={styles.content}
      />

      {openTag && open.kind === 'rename' && (
        <RenameTag
          tag={openTag}
          tags={tags}
          onRename={(to, merging) => change(merging ? 'merge' : 'rename', openTag, (db, userId) => renameTag(db, userId, openTag.name, to))}
          onCancel={() => setOpen(undefined)}
        />
      )}
      {openTag && open.kind === 'remove' && (
        <ConfirmDialog
          icon={<TrashIcon color={colors.danger} size={24} />}
          title={`Remove #${openTag.name}?`}
          message={`It comes off ${plural(openTag.notes, 'note')}, on every device. ${openTag.notes === 1 ? 'The note stays.' : 'The notes stay.'}`}
          confirm="Remove tag"
          cancel="Keep tag"
          onConfirm={() => change('remove', openTag, (db, userId) => removeTag(db, userId, openTag.name))}
          onCancel={() => setOpen(undefined)}
        />
      )}
    </SafeAreaView>
  );
}

function TagRow({ tag, place, onRename, onRemove }: { tag: ListedTag; place: Place; onRename(): void; onRemove(): void }) {
  const colors = useColors();
  const listed = tag.notes - tag.archived;
  const count = [listed > 0 && plural(listed, 'note'), tag.archived > 0 && `${tag.archived} archived`].filter(Boolean).join(' · ');
  return (
    <View testID="tag" style={[styles.row, cardRow(place, colors)]}>
      <View style={styles.rowText}>
        <Text testID="tag-name" style={[styles.name, { color: colors.ink }]}>{`#${tag.name}`}</Text>
        <Text style={[styles.count, { color: colors.secondary }]}>{count}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Rename tag ${tag.name}`} onPress={onRename} style={styles.navButton}>
        <PencilIcon color={colors.ink} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove tag ${tag.name}`} onPress={onRemove} style={styles.navButton}>
        <TrashIcon color={colors.danger} />
      </Pressable>
    </View>
  );
}

type RenameProps = { tag: ListedTag; tags: ListedTag[]; onRename(to: string, merging: boolean): void; onCancel(): void };

function RenameTag({ tag, tags, onRename, onCancel }: RenameProps) {
  const colors = useColors();
  const [typed, setTyped] = useState(tag.name);
  const to = typed.trim();
  const into = tags.find((other) => other.name !== tag.name && foldedTag(other.name) === foldedTag(to));
  const canSave = to !== '' && to !== tag.name;
  const save = () => onRename(to, into !== undefined);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior="padding" style={styles.centre}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close rename"
          onPress={onCancel}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        />
        <View style={[styles.dialog, { backgroundColor: colors.card }]}>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.dialogBody} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={[styles.dialogTitle, { color: colors.ink }]}>{`Rename #${tag.name}`}</Text>
            <TextField
              accessibilityLabel="Tag name"
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              value={typed}
              onChangeText={setTyped}
              onSubmitEditing={canSave ? save : undefined}
              style={[styles.input, { color: colors.ink, borderColor: colors.ink }]}
            />
            {into && (
              <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.body }]}>
                {`#${into.name} already exists. Merging puts ${tag.notes === 1 ? 'this note' : `these ${tag.notes} notes`} under it.`}
              </Text>
            )}
          </ScrollView>
          <View style={styles.dialogButtons}>
            <Button label={into ? 'Merge' : 'Save'} variant="accent" disabled={!canSave} onPress={save} />
            <Button label="Cancel" variant="outline" onPress={onCancel} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  nav: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  navButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    ...readingColumn,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 24,
  },
  header: {
    gap: 14,
    paddingBottom: 14,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  problem: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    marginHorizontal: 20,
    marginBottom: 8,
    borderRadius: 12,
  },
  find: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
  },
  findInput: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingLeft: 16,
    paddingRight: 6,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  count: {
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
    width: '100%',
    alignSelf: 'center',
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  dialogBody: {
    gap: 14,
  },
  dialogTitle: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
  },
  input: {
    minHeight: 48,
    borderWidth: 2,
    borderRadius: 14,
    paddingHorizontal: 12,
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  dialogButtons: {
    gap: 10,
  },
});

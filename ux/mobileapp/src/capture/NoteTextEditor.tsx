import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TextField } from '@/components/TextField';
import { NoteEditor, type NoteEditorHandle } from '@/editor/NoteEditor';
import { fonts, useColors } from '@/theme';
import { NoteToolbar } from './NoteToolbar';
import { DictationBar, PillButton } from './parts';
import { useDictation } from './useDictation';

type Fields = { title: string; content: string };

type Props = {
  initial: Fields;
  onSave(fields: Fields): void;
  /** Closes the editor, leaving the note as it was. */
  onCancel(): void;
};

/** Edits a note's title and text alone. */
export function NoteTextEditor({ initial, onSave, onCancel }: Props) {
  const colors = useColors();
  const editor = useRef<NoteEditorHandle>(null);
  const [title, setTitle] = useState(initial.title);
  const [content, setContent] = useState(initial.content);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const dictation = useDictation((text) => editor.current?.insertDictation(text));

  const save = async () => {
    if (!editor.current || saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const markdown = (await editor.current.getMarkdown()).trim();
      if (markdown) return onSave({ title, content: markdown });
    } catch {
      setSaveFailed(true);
    }
    setSaving(false);
  };

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderColor: colors.border }]}>
        <PillButton label="Cancel" variant="outline" onPress={onCancel} />
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
          Edit note
        </Text>
        <PillButton label="Save" disabled={content.trim() === '' || dictation.listening || saving} onPress={save} />
      </View>
      <View style={styles.body}>
        {saveFailed && (
          <Text accessibilityRole="alert" style={[styles.saveFailed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            Memory Lab couldn’t save this note. Try again.
          </Text>
        )}
        <TextField
          accessibilityLabel="Title"
          placeholder="Title"
          placeholderTextColor={colors.secondary}
          value={title}
          onChangeText={setTitle}
          style={[styles.title, { color: colors.ink }]}
        />
        <View style={styles.editor}>
          <NoteEditor ref={editor} markdown={initial.content} onChange={setContent} />
        </View>
      </View>
      <DictationBar dictation={dictation} />
      <NoteToolbar editor={editor} dictation={dictation} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heading: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  body: {
    flex: 1,
    padding: 20,
    gap: 14,
  },
  saveFailed: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    padding: 0,
  },
  editor: {
    flex: 1,
  },
});

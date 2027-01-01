import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { barText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { useAndroidBack } from '@/components/useAndroidBack';
import { NoteEditor, type NoteEditorHandle, type NoteFormat } from '@/editor/NoteEditor';
import { fonts, useColors } from '@/theme';
import { useWritingLeft } from '@/writing/useKeptWriting';
import { useUnsavedWriting } from '@/writing/useUnsavedWriting';
import { AskAiPanel, RewriteUndo, useAskAi } from './AskAiPanel';
import { ChangedElsewhere } from './ChangedElsewhere';
import { changedFields, draftChanged, ontoNote, type NoteDraft, type NoteField } from './draft';
import { LinkPicker, useTypedLink } from './LinkPicker';
import { NoteToolbar } from './NoteToolbar';
import { DictationBar, PillButton } from './parts';
import { TitleField } from './TitleField';
import { useDictation } from './useDictation';

type Fields = { title: string; content: string };

type TextWriting = { from: NoteDraft; draft: NoteDraft; clashes: NoteField[] };

type Props = {
  noteId: string;
  /** Where its writing is kept on the phone until it is saved or discarded. */
  place: string;
  initial: NoteDraft;
  onSave(fields: Fields): void;
  /** Closes the editor, leaving the note as it was. */
  onClose(): void;
};

/** The page's answer, or undefined if it gives none in time, as when the phone has closed the page. */
function answerWithin(ms: number, answer: Promise<string> | undefined): Promise<string | undefined> {
  return Promise.race([answer, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]).catch(() => undefined);
}

/** Edits a note's title and text alone. */
export function NoteTextEditor({ noteId, place, initial, onSave, onClose }: Props) {
  const colors = useColors();
  const editor = useRef<NoteEditorHandle>(null);
  const [formats, setFormats] = useState<NoteFormat[]>([]);
  const link = useTypedLink(editor);
  const askAi = useAskAi(editor);
  const left = useWritingLeft<TextWriting>(place);
  const [opened] = useState(() => {
    if (!left) return { draft: initial, clashes: [] };
    const { draft, clashes } = ontoNote(left.draft, left.from, initial);
    return { draft, clashes: [...left.clashes, ...clashes] };
  });
  const [title, setTitle] = useState(opened.draft.title);
  const [content, setContent] = useState(opened.draft.content);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const dictation = useDictation((text) => editor.current?.insertDictation(text));

  const draft = { ...initial, title, content };
  const changed = draftChanged(draft, initial) || dictation.heard.trim() !== '';
  const writingOf = (draft: NoteDraft): TextWriting => ({ from: initial, draft, clashes: opened.clashes });
  const unsaved = useUnsavedWriting(place, changed ? writingOf(draft) : null, {
    discards: 'changes',
    onAsk: () => {
      if (dictation.listening) dictation.stop();
    },
  });

  const edited = useRef(false);
  const closing = useRef(false);
  const latest = useRef(draft);
  latest.current = draft;

  // The page may hold words it hasn't reported yet, such as the last ones dictated.
  const closeKeeping = async () => {
    if (closing.current || saving) return;
    closing.current = true;
    const markdown = await answerWithin(1000, editor.current?.getMarkdown());
    // Save or Cancel has closed it meanwhile.
    if (!editor.current) return;
    const last = edited.current && markdown !== undefined ? { ...latest.current, content: markdown } : latest.current;
    unsaved.closeKeeping(draftChanged(last, initial) ? writingOf(last) : null, onClose);
  };
  useAndroidBack(dictation.listening ? dictation.stop : closeKeeping);

  const save = async () => {
    if (!editor.current || saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const markdown = (await editor.current.getMarkdown()).trim();
      if (markdown) {
        unsaved.finish();
        return onSave({ title, content: markdown });
      }
    } catch {
      setSaveFailed(true);
    }
    unsaved.resume();
    setSaving(false);
  };

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderColor: colors.border }]}>
        <PillButton {...barText} label="Cancel" variant="outline" onPress={() => unsaved.close(onClose)} />
        <Text {...barText} accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
          Edit note
        </Text>
        <PillButton {...barText} label="Save" disabled={content.trim() === '' || dictation.listening || saving} onPress={save} />
      </View>
      <ScrollView
        testID="note-form"
        {...link.form}
        style={styles.scroll}
        contentContainerStyle={styles.body}
        alwaysBounceVertical={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollBeginDrag={() => editor.current?.blur()}
      >
        {changedFields(draft, initial).some((field) => opened.clashes.includes(field)) && <ChangedElsewhere />}
        {saveFailed && (
          <Text accessibilityRole="alert" style={[styles.saveFailed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            Memory Lab couldn’t save this note. Try again.
          </Text>
        )}
        <TitleField value={title} onChangeText={setTitle} onNext={() => editor.current?.focus()} />
        <View testID="note-text" onLayout={link.onEditorLayout} style={styles.editor}>
          <NoteEditor
            ref={editor}
            markdown={opened.draft.content}
            onChange={setContent}
            onEdit={() => (edited.current = true)}
            onFormats={setFormats}
            onTypedLink={link.onTypedLink}
            onRewriteState={askAi.onRewriteState}
          />
        </View>
      </ScrollView>
      <DictationBar dictation={dictation} />
      {askAi.asked ? (
        <AskAiPanel key={askAi.asked.key} ask={askAi} editor={editor} note={draft} />
      ) : (
        <LinkPicker link={link} editor={editor} noteId={noteId} note={draft} />
      )}
      <RewriteUndo ask={askAi} editor={editor} />
      <NoteToolbar editor={editor} formats={formats} onLinkNote={link.start} askAi={askAi} dictation={dictation} />
      {unsaved.question}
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
  scroll: {
    flex: 1,
  },
  body: {
    flexGrow: 1,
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
  editor: {
    flexGrow: 1,
    minHeight: 160,
  },
});

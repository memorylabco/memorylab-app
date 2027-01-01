import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { readingColumn } from '@/components/column';
import { barText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { useAndroidBack } from '@/components/useAndroidBack';
import { NoteEditor, shortestText, type NoteEditorHandle, type NoteFormat } from '@/editor/NoteEditor';
import { fonts, useColors } from '@/theme';
import { useWritingLeft } from '@/writing/useKeptWriting';
import { useUnsavedWriting } from '@/writing/useUnsavedWriting';
import { AskAiPanel, RewriteUndo, useAskAi } from './AskAiPanel';
import { changedFields, draftChanged, type NoteDraft } from './draft';
import { textLeft, type FormWriting } from './formWriting';
import { LeftUnsaved } from './LeftUnsaved';
import { LinkPicker, useTypedLink } from './LinkPicker';
import { NoteToolbar } from './NoteToolbar';
import { DictationBar, PillButton } from './parts';
import { TitleField } from './TitleField';
import { useCaretInView } from './useCaretInView';
import { useDictation } from './useDictation';

type Fields = { title: string; content: string };

type Props = {
  noteId: string;
  /** Where its writing is kept on the phone until it is saved or discarded, with any other changes left to the note. */
  place: string;
  initial: NoteDraft;
  /** Saves the title and text. `beside` is what was left of the note's other changes, for its place to keep. */
  onSave(fields: Fields, beside: FormWriting | null): void;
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
  const view = useCaretInView();
  const link = useTypedLink(editor);
  const askAi = useAskAi(editor);
  const left = useWritingLeft<FormWriting>(place);
  const [opened] = useState(() => textLeft(left, initial));
  const [title, setTitle] = useState(opened.title);
  const [content, setContent] = useState(opened.content);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const dictation = useDictation((text) => editor.current?.insertDictation(text));

  const draft = { ...initial, title, content };
  const changed = draftChanged(draft, initial) || dictation.heard.trim() !== '';
  const unsaved = useUnsavedWriting(place, changed ? opened.with({ title, content }) : null, {
    discards: 'changes',
    beside: opened.beside,
    onAsk: () => {
      if (dictation.listening) dictation.stop();
    },
  });

  const cameBack = draftChanged({ ...initial, title: opened.title, content: opened.content }, initial);
  const changedElsewhere = changedFields(draft, initial).some((field) => opened.clashes.includes(field));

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
    unsaved.closeKeeping(draftChanged(last, initial) ? opened.with({ title: last.title, content: last.content }) : null, onClose);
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
        return onSave({ title, content: markdown }, opened.beside);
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
        {...view.form}
        style={styles.scroll}
        contentContainerStyle={styles.body}
        alwaysBounceVertical={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollBeginDrag={() => editor.current?.blur()}
      >
        {(changedElsewhere || (cameBack && changed)) && <LeftUnsaved changedElsewhere={changedElsewhere} />}
        {saveFailed && (
          <Text accessibilityRole="alert" style={[styles.saveFailed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            Memory Lab couldn’t save this note. Try again.
          </Text>
        )}
        <TitleField value={title} onChangeText={setTitle} onNext={() => editor.current?.focus()} />
        <View testID="note-text" onLayout={view.onEditorLayout} style={styles.editor}>
          <NoteEditor
            ref={editor}
            markdown={opened.content}
            onChange={setContent}
            onEdit={() => (edited.current = true)}
            onFormats={setFormats}
            onCaret={view.onCaret}
            onTypedLink={link.onTypedLink}
            onRewriteState={askAi.onRewriteState}
          />
          {/* The rest of the screen, as the text is only as tall as its words. */}
          <Pressable accessible={false} onPress={() => editor.current?.focus('end')} style={styles.below} />
        </View>
      </ScrollView>
      <DictationBar dictation={dictation} />
      {askAi.asked ? (
        <AskAiPanel key={askAi.asked.key} ask={askAi} editor={editor} note={draft} beforeReport={dictation.stop} />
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
    ...readingColumn,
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
    minHeight: shortestText,
  },
  below: {
    flexGrow: 1,
  },
});

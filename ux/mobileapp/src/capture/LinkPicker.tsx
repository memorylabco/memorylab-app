import { deckColor, fold, MIN_WORDS, noteWords, titleMatches, type ContentDocument, type NoteText } from '@memorylab/core';
import { allNotes, archivedDecks, createNote, decks, type Database } from '@memorylab/storage';
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { CloseIcon, PlusIcon } from '@/components/icons';
import { barText } from '@/components/largeText';
import { Highlighted } from '@/components/NoteRow';
import { Text } from '@/components/Text';
import type { NoteEditorHandle, TypedLink } from '@/editor/NoteEditor';
import { titleOf, ungrouped } from '@/notes/notes';
import { appDatabase } from '@/storage/appDatabase';
import { useContent, useUserId, useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { suggestLinks, type LinkedNote } from './linkSuggestions';
import { useConnectivity } from './useConnectivity';

const TITLE_MATCHES = 5;
const RELATED = 3;
const LINE_MARGIN = 12;

/** The `[[` being typed in an editor, and whether the picker shows for it. */
export function useTypedLink(editor: RefObject<NoteEditorHandle | null>) {
  const [typed, setTyped] = useState<TypedLink | null>(null);
  // Where the [[ kept as text starts, until the cursor leaves it.
  const [keptAt, setKeptAt] = useState<number | null>(null);
  const open = typed?.focused && typed.from !== keptAt ? typed : null;

  const form = useRef<ScrollViewInstance>(null);
  const scrolled = useRef(0);
  const [formHeight, setFormHeight] = useState(0);
  const [editorTop, setEditorTop] = useState(0);
  const lineEnd = open && editorTop + open.bottom + LINE_MARGIN;
  // The picker takes room from the form, which would leave the line being typed under it.
  useEffect(() => {
    if (lineEnd !== null && formHeight > 0 && scrolled.current < lineEnd - formHeight) {
      form.current?.scrollTo({ y: lineEnd - formHeight, animated: false });
    }
  }, [lineEnd, formHeight]);

  return {
    query: open && open.query,
    /** For the ScrollView the editor is in. */
    form: {
      ref: form,
      scrollEventThrottle: 16,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => (scrolled.current = event.nativeEvent.contentOffset.y),
      onLayout: (event: LayoutChangeEvent) => setFormHeight(event.nativeEvent.layout.height),
    },
    /** For the view the editor is in, straight inside that ScrollView. */
    onEditorLayout: (event: LayoutChangeEvent) => setEditorTop(event.nativeEvent.layout.y),
    onTypedLink: (next: TypedLink | null) => {
      setTyped(next);
      setKeptAt((at) => (at === next?.from ? at : null));
    },
    keepAsText: () => setKeptAt(typed?.from ?? null),
    start: () => {
      setKeptAt(null);
      editor.current?.startNoteLink();
    },
  };
}

type Asked = Map<string, Promise<LinkedNote[]>>;

type Props = {
  link: ReturnType<typeof useTypedLink>;
  editor: RefObject<NoteEditorHandle | null>;
  /** The note being written, which is never offered. */
  noteId?: string;
  note: NoteText;
  /** Whether the note may be sent to find notes related to it. */
  related?: boolean;
};

/** Offers notes to link to above the toolbar, while a `[[` is being typed. */
export function LinkPicker({ link, ...props }: Props) {
  // Kept while the note is open, so the same text is asked about once.
  const asked = useRef<Asked>(new Map());
  return link.query === null ? null : <Picker {...props} query={link.query} onClose={link.keepAsText} asked={asked.current} />;
}

function useRelated(note: NoteText & { id?: string }, allowed: boolean, asked: Asked): 'offline' | 'asking' | LinkedNote[] {
  const auth = useAuth();
  const userId = useUserId();
  const connectivity = useConnectivity();
  // The note as it was when the picker opened.
  const [about] = useState(note);
  const [found, setFound] = useState<LinkedNote[]>();
  const asks = allowed && connectivity === 'online' && noteWords(about).length >= MIN_WORDS;

  useEffect(() => {
    if (!asks) return;
    let current = true;
    const key = `${about.title}\n${about.content}`;
    let asking = asked.get(key);
    if (!asking) {
      asking = suggestLinks(appDatabase(), userId, about, auth.authorizedFetch, undefined, Infinity);
      asked.set(key, asking);
      asking.catch(() => asked.delete(key));
    }
    asking.then(
      (notes) => current && setFound(notes),
      () => current && setFound([]),
    );
    return () => {
      current = false;
    };
  }, [asks, about, asked]);

  if (!allowed) return [];
  if (connectivity === 'offline') return 'offline';
  return asks ? (found ?? 'asking') : [];
}

const readNotes = (db: Database, userId: string) => ({
  notes: allNotes(db, userId),
  decks: new Map([...decks(db, userId), ...archivedDecks(db, userId)].map((deck) => [deck.id, deck])),
});

type PickerProps = Omit<Props, 'link'> & { query: string; onClose(): void; asked: Asked };

function Picker({ editor, noteId, note, related: mayAsk = true, query, onClose, asked }: PickerProps) {
  const colors = useColors();
  const write = useWrite();
  const stored = useContent(readNotes);
  const related = useRelated({ id: noteId, ...note }, mayAsk, asked);
  const [createFailed, setCreateFailed] = useState(false);

  const typed = query.trim();
  const others = stored.notes.filter((other) => other.id !== noteId);
  const byTitle = titleMatches(others, query, TITLE_MATCHES);
  const shown = new Set(byTitle.map(({ id }) => id));
  const byId = new Map(others.map((other) => [other.id, other]));
  const byMeaning = Array.isArray(related)
    ? related.flatMap(({ id }) => (shown.has(id) ? [] : (byId.get(id) ?? []))).slice(0, RELATED)
    : [];
  const named = others.some((other) => fold(titleOf(other).trim()) === fold(typed));
  const relatedNote =
    related === 'offline' ? 'You’re offline, so related notes are off.' : related === 'asking' ? 'Finding related notes…' : undefined;

  const create = () => {
    const id = randomUUID();
    try {
      write((db, userId) => createNote(db, userId, id, { title: typed, content: '', tags: [], topicId: null }));
    } catch {
      setCreateFailed(true);
      return;
    }
    editor.current?.linkTypedText(id, typed);
  };

  const row = (other: ContentDocument) => {
    const title = titleOf(other);
    const deck = typeof other.topicId === 'string' ? stored.decks.get(other.topicId) : undefined;
    const deckTitle = typeof deck?.title === 'string' && deck.title.trim() ? deck.title : ungrouped;
    return (
      <Pressable
        key={other.id}
        accessibilityRole="button"
        accessibilityLabel={`Link to ${title}, ${deckTitle}`}
        onPress={() => editor.current?.linkTypedText(other.id, title)}
        style={styles.row}
      >
        <View style={[styles.swatch, { backgroundColor: (deck && deckColor(deck)) ?? colors.border }]} />
        <View style={styles.rowText}>
          <Highlighted text={title} query={query} lines={2} style={[styles.title, { color: colors.ink }]} />
          <Text numberOfLines={1} style={[styles.meta, { color: colors.secondary }]}>
            {deckTitle}
          </Text>
        </View>
      </Pressable>
    );
  };

  return (
    <View testID="link-picker" style={[styles.picker, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.header}>
        <Text {...barText} accessibilityRole="header" numberOfLines={1} style={[styles.heading, { color: colors.ink }]}>
          {typed ? `Link “${typed}” to a note` : 'Link a note'}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Keep as text" onPress={onClose} style={styles.close}>
          <CloseIcon color={colors.ink} size={18} />
        </Pressable>
      </View>
      {/* A tap would otherwise close the keyboard first. */}
      <ScrollView keyboardShouldPersistTaps="always" contentContainerStyle={styles.list}>
        {createFailed && (
          <Text accessibilityRole="alert" style={[styles.note, { color: colors.ink }]}>
            Memory Lab couldn’t create this note. Try again.
          </Text>
        )}
        {byTitle.length > 0 && <Text style={[styles.label, { color: colors.secondary }]}>{typed ? 'Title matches' : 'Recent notes'}</Text>}
        {byTitle.map(row)}
        {/* Above the related notes, which arrive late and would push it from under a finger. */}
        {typed !== '' && !named && (
          <Pressable accessibilityRole="button" onPress={create} style={styles.row}>
            <PlusIcon color={colors.link} size={16} />
            <Text style={[styles.title, styles.rowText, { color: colors.link }]}>{`Create note “${typed}”`}</Text>
          </Pressable>
        )}
        {(byMeaning.length > 0 || relatedNote) && <Text style={[styles.label, { color: colors.secondary }]}>Related by meaning</Text>}
        {byMeaning.map(row)}
        {relatedNote && <Text style={[styles.note, { color: colors.secondary }]}>{relatedNote}</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  picker: {
    maxHeight: '50%',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 20,
    paddingRight: 8,
  },
  heading: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    paddingBottom: 8,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 2,
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 6,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  rowText: {
    flex: 1,
  },
  title: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  meta: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  note: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    paddingHorizontal: 20,
    paddingVertical: 6,
  },
});

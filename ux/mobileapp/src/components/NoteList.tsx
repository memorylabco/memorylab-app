import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { matches } from '@/notes/notes';
import { fonts, useColors } from '@/theme';

export type NoteRowData = {
  id: string;
  title: string;
  snippet: string;
  meta: string;
  edited?: string;
};

export function Highlighted({ text, query, lines, style }: { text: string; query: string; lines: number; style: StyleProp<TextStyle> }) {
  const colors = useColors();
  return (
    <Text style={style} numberOfLines={lines}>
      {matches(text, query).map((part, index) =>
        part.match ? (
          <Text key={index} style={{ backgroundColor: colors.accentTint, color: colors.onAccentTint }}>
            {part.text}
          </Text>
        ) : (
          part.text
        ),
      )}
    </Text>
  );
}

export function NoteList({ notes, query = '', snippetLines = 2 }: { notes: NoteRowData[]; query?: string; snippetLines?: number }) {
  const colors = useColors();
  const router = useRouter();

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {notes.map((note, index) => (
        <Pressable
          key={note.id}
          accessibilityRole="link"
          accessibilityLabel={note.title}
          onPress={() => router.push({ pathname: '/note/[id]', params: { id: note.id } })}
          style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
        >
          <View style={styles.titleLine}>
            <Highlighted text={note.title} query={query} lines={2} style={[styles.title, { color: colors.ink }]} />
            {note.edited && <Text style={[styles.edited, { color: colors.secondary }]}>{note.edited}</Text>}
          </View>
          {note.snippet !== '' && (
            <Highlighted text={note.snippet} query={query} lines={snippetLines} style={[styles.snippet, { color: colors.secondary }]} />
          )}
          <Text style={[styles.meta, { color: colors.secondary }]}>{note.meta}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    overflow: 'hidden',
  },
  row: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 4,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  edited: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  snippet: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
  meta: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
  },
});

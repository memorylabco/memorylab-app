import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/components/Text';
import { matches } from '@/notes/notes';
import { fonts, useColors } from '@/theme';
import { cardRow, type Place } from './cardRow';
import { stacked, useLargeText } from './largeText';

export type NoteRowData = {
  id: string;
  title: string;
  /** What a screen reader calls it, when that is more than its title. */
  label?: string;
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

type Props = { note: NoteRowData; place: Place; query?: string; snippetLines?: number };

export function NoteRow({ note, place, query = '', snippetLines = 2 }: Props) {
  const colors = useColors();
  const router = useRouter();
  const large = useLargeText();

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={note.label ?? note.title}
      onPress={() => router.push({ pathname: '/note/[id]', params: { id: note.id } })}
      style={[styles.row, cardRow(place, colors)]}
    >
      <View style={[styles.titleLine, large && stacked]}>
        <Highlighted text={note.title} query={query} lines={large ? 3 : 2} style={[styles.title, { color: colors.ink }]} />
        {note.edited && <Text style={[styles.edited, { color: colors.secondary }]}>{note.edited}</Text>}
      </View>
      {note.snippet !== '' && (
        <Highlighted text={note.snippet} query={query} lines={snippetLines} style={[styles.snippet, { color: colors.secondary }]} />
      )}
      <Text style={[styles.meta, { color: colors.secondary }]}>{note.meta}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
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

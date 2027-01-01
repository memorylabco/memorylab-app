import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/components/Text';
import { matches } from '@/notes/notes';
import { fonts, useColors } from '@/theme';
import { cardRow, type Place } from './cardRow';
import { CheckIcon } from './icons';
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

type Props = {
  note: NoteRowData;
  place: Place;
  query?: string;
  snippetLines?: number;
  onLongPress?(): void;
  /** Makes the row one to tick, rather than a link to its note. */
  tick?: { on: boolean; onToggle(): void };
  /** Controls of the row's own, which a screen reader can't reach inside its link. */
  below?: ReactNode;
};

export function NoteRow({ note, place, query = '', snippetLines = 2, onLongPress, tick, below }: Props) {
  const colors = useColors();
  const router = useRouter();
  const large = useLargeText();

  return (
    <View style={[cardRow(place, colors), tick?.on && { backgroundColor: colors.picked }]}>
      <Pressable
        accessibilityRole={tick ? 'checkbox' : 'link'}
        accessibilityLabel={note.label ?? note.title}
        accessibilityState={tick && { checked: tick.on }}
        onPress={tick ? tick.onToggle : () => router.push({ pathname: '/note/[id]', params: { id: note.id } })}
        // Without one, the end of the long press that made the row one to tick would count as a press, and untick it.
        onLongPress={tick ? tick.onToggle : onLongPress}
        style={[styles.row, tick && styles.ticked]}
      >
        {tick && (
          <View style={[styles.tick, tick.on ? { backgroundColor: colors.ink } : { borderWidth: 2, borderColor: colors.radio }]}>
            {tick.on && <CheckIcon color={colors.background} size={14} />}
          </View>
        )}
        <View style={[styles.titleLine, large && stacked]}>
          <Highlighted text={note.title} query={query} lines={large ? 3 : 2} style={[styles.title, { color: colors.ink }]} />
          {note.edited && <Text style={[styles.edited, { color: colors.secondary }]}>{note.edited}</Text>}
        </View>
        {note.snippet !== '' && (
          <Highlighted text={note.snippet} query={query} lines={snippetLines} style={[styles.snippet, { color: colors.secondary }]} />
        )}
        <Text style={[styles.meta, { color: colors.secondary }]}>{note.meta}</Text>
      </Pressable>
      {below}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 4,
  },
  ticked: {
    paddingLeft: 52,
  },
  tick: {
    position: 'absolute',
    left: 16,
    top: 14,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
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

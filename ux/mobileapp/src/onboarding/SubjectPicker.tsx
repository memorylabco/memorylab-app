import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { fonts, useColors } from '@/theme';

export const subjects = ['Languages', 'Biology', 'Medicine', 'History', 'Law', 'Programming', 'Maths', 'Psychology', 'Economics', 'Music'];

type Props = {
  shown: readonly string[];
  picked: ReadonlySet<string>;
  /** Those whose decks are made, which stay picked. */
  made: ReadonlySet<string>;
  onToggle: (subject: string) => void;
  typed: string;
  onType: (text: string) => void;
  onAdd: () => void;
};

/** The subjects to pick from, and a field that adds one of the person's own. */
export function SubjectPicker({ shown, picked, made, onToggle, typed, onType, onAdd }: Props) {
  const colors = useColors();
  return (
    <>
      <View style={styles.chips}>
        {shown.map((subject) => {
          const checked = picked.has(subject);
          return (
            <Pressable
              key={subject}
              accessibilityRole="checkbox"
              accessibilityLabel={subject}
              accessibilityState={{ checked, disabled: made.has(subject) }}
              disabled={made.has(subject)}
              onPress={() => onToggle(subject)}
              style={[styles.chip, checked ? { backgroundColor: colors.ink, borderColor: colors.ink } : { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <Text style={[styles.chipLabel, checked && styles.chipChecked, { color: checked ? colors.background : colors.ink }]}>{subject}</Text>
            </Pressable>
          );
        })}
      </View>
      <TextField
        accessibilityLabel="Add a subject"
        placeholder="Add your own, such as Organic chemistry"
        placeholderTextColor={colors.secondary}
        value={typed}
        onChangeText={onType}
        onSubmitEditing={onAdd}
        submitBehavior="submit"
        returnKeyType="done"
        autoCapitalize="sentences"
        style={[styles.field, { color: colors.ink, borderColor: colors.border, backgroundColor: colors.card }]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 34, maxWidth: '100%', paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, borderRadius: 17, justifyContent: 'center' },
  chipLabel: { fontFamily: fonts.bodySemiBold, fontSize: 13 },
  chipChecked: { fontFamily: fonts.bodyBold },
  field: { minHeight: 50, paddingHorizontal: 14, borderWidth: 1, borderRadius: 14, fontFamily: fonts.body, fontSize: 15 },
});

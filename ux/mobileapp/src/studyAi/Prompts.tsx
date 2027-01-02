import { Pressable, StyleSheet, View } from 'react-native';

import { AskIcon, IdeaIcon, PlusIcon, QuizIcon } from '@/components/icons';
import { stacked, useLargeText } from '@/components/largeText';
import { Text, useTextScale } from '@/components/Text';
import { fonts, useColors } from '@/theme';
import { promptText, type Prompt } from './promptsFor';

const icons = { quiz: QuizIcon, explain: IdeaIcon, ask: AskIcon, add: PlusIcon };

// Any larger, and the longest prompt without a name doesn't fit on two lines of a small phone.
const largest = 1.7;

// A space at the end of a text takes no room.
const joined = (words: string) => words.replace(/^ | $/g, '\u00a0');

/** What Study AI offers to do as it opens, in rows that are all alike. */
export function Prompts({ prompts, disabled, onChoose }: { prompts: Prompt[]; disabled: boolean; onChoose: (prompt: Prompt) => void }) {
  const colors = useColors();
  const large = useLargeText();
  const scale = useTextScale(styles.text, largest);
  const text = [styles.text, { color: colors.ink }];
  return (
    <View accessibilityLabel="Suggestions" style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {prompts.map((prompt, index) => {
        const Icon = icons[prompt.does];
        const label = promptText(prompt);
        return (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={prompt.starts && 'Starts a message for you to finish'}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => onChoose(prompt)}
            style={[
              styles.row,
              large && { minHeight: 2 * lineHeight * scale + 2 * padding },
              index > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
            ]}
          >
            <View style={[styles.content, disabled && styles.disabled]}>
              <Icon color={colors.secondary} size={18} />
              {prompt.name === undefined ? (
                <Text maxFontSizeMultiplier={largest} numberOfLines={large ? 2 : 1} style={[text, styles.whole]}>
                  {label}
                </Text>
              ) : (
                // Android can't cut the middle of a text on two lines, so at large text the name has the second to itself.
                <View style={[styles.parts, large && stacked]}>
                  <Text maxFontSizeMultiplier={largest} style={text}>{joined(prompt.before)}</Text>
                  <View style={styles.named}>
                    <Text maxFontSizeMultiplier={largest} numberOfLines={1} ellipsizeMode="middle" style={[text, styles.name]}>
                      {prompt.name}
                    </Text>
                    {prompt.after !== undefined && <Text maxFontSizeMultiplier={largest} style={text}>{joined(prompt.after)}</Text>}
                  </View>
                </View>
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const lineHeight = 20;
const padding = 12;

const styles = StyleSheet.create({
  list: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  row: {
    minHeight: 52,
    justifyContent: 'center',
    paddingVertical: padding,
    paddingHorizontal: 14,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  disabled: {
    opacity: 0.4,
  },
  parts: {
    flex: 1,
    flexDirection: 'row',
  },
  named: {
    flexShrink: 1,
    maxWidth: '100%',
    flexDirection: 'row',
  },
  whole: {
    flex: 1,
  },
  name: {
    flexShrink: 1,
  },
  text: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight,
  },
});

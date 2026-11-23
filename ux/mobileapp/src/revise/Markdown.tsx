import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { fonts, useColors } from '@/theme';

type Block =
  | { kind: 'paragraph'; text: string }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'item'; marker: string; text: string }
  | { kind: 'code'; text: string };

export function blocksOf(markdown: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join('\n') });
    paragraph = [];
  };
  const lines = markdown.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }
    const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ordered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (heading) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] });
    } else if (bullet) {
      flush();
      blocks.push({ kind: 'item', marker: '•', text: bullet[1] });
    } else if (ordered) {
      flush();
      blocks.push({ kind: 'item', marker: `${ordered[1]}.`, text: ordered[2] });
    } else paragraph.push(line.replace(/^\s*>\s?/, ''));
  }
  flush();
  return blocks;
}

// Note links and citations follow the web's markdown extensions; images are not shown on the phone.
// An asterisk beside a space isn't emphasis, so `2 * 3 * 4` keeps its asterisks.
const inlinePattern =
  /\\([\\`*_[\]{}()#+\-.!|])|\*\*((?:\\.|[^\s\\])(?:(?:\\.|[^\\])*?(?:\\.|[^\s\\]))??)\*\*|__((?:\\.|[^\s\\])(?:(?:\\.|[^\\])*?(?:\\.|[^\s\\]))??)__|\*((?:\\.|[^\s*\\])(?:(?:\\.|[^*\\])*?(?:\\.|[^\s*\\]))?)\*|`([^`]+)`|!\[[^\]]*\]\([^)]*\)|\[\[([^\]|]+)\|([^\]]+)\]\]|\[\[([^\]|]+)\]\]|\[source:[0-9a-f-]{36}\]|\[([^\]]+)\]\([^)]*\)/gi;

export function Inline({ text }: { text: string }): ReactNode {
  const colors = useColors();
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(inlinePattern)) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const key = match.index;
    const [, escaped, bold, bold2, italic, code, , linkText, pending, link] = match;
    if (escaped) nodes.push(escaped);
    else if (bold ?? bold2)
      nodes.push(
        <Text key={key} style={styles.bold}>
          <Inline text={(bold ?? bold2)!} />
        </Text>,
      );
    else if (italic)
      nodes.push(
        <Text key={key} style={styles.italic}>
          <Inline text={italic} />
        </Text>,
      );
    else if (code)
      nodes.push(
        <Text key={key} style={[styles.code, { backgroundColor: colors.chip }]}>
          {code}
        </Text>,
      );
    else if (linkText ?? pending ?? link) nodes.push(linkText ?? pending ?? link);
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function Markdown({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const colors = useColors();
  return (
    <View style={styles.blocks}>
      {blocksOf(text).map((block, i) => {
        switch (block.kind) {
          case 'heading':
            return (
              <Text key={i} style={[style, styles.heading, { fontSize: block.level <= 2 ? 20 : 17 }]}>
                <Inline text={block.text} />
              </Text>
            );
          case 'item':
            return (
              <View key={i} style={styles.item}>
                <Text style={style}>{block.marker}</Text>
                <Text style={[style, styles.itemText]}>
                  <Inline text={block.text} />
                </Text>
              </View>
            );
          case 'code':
            return (
              <Text key={i} style={[style, styles.code, { backgroundColor: colors.chip }]}>
                {block.text}
              </Text>
            );
          default:
            return (
              <Text key={i} style={style}>
                <Inline text={block.text} />
              </Text>
            );
        }
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  blocks: {
    gap: 10,
  },
  bold: {
    fontFamily: fonts.bodyBold,
  },
  italic: {
    fontStyle: 'italic',
  },
  code: {
    fontFamily: 'Courier',
    borderRadius: 4,
  },
  heading: {
    fontFamily: fonts.heading,
  },
  item: {
    flexDirection: 'row',
    gap: 8,
    paddingLeft: 4,
  },
  itemText: {
    flex: 1,
  },
});

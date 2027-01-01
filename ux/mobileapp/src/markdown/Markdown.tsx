import { withoutBegun } from '@memorylab/core/formulas';
import { useState } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';
import { readCloze, readMarkdown, type Blanks, type Block } from './read';
import { Runs, useBesideLine } from './Runs';
import { Table } from './Table';

type Props = {
  text: string;
  style?: StyleProp<TextStyle>;
  /** The text is Study AI's own markdown, in which brackets always hold a formula. */
  answer?: boolean;
  /** The text is still being written, so a formula or a table's row shows once it is whole. */
  writing?: boolean;
};

/** Markdown formatted as web v2 shows it, but for images, which the phone leaves out. */
export function Markdown({ text, style, answer = false, writing = false }: Props) {
  return <Blocks blocks={readMarkdown(writing ? withoutBegun(text) : text, answer)} style={style} />;
}

/** A cloze's markdown, with each `{{answer}}` in it shown as `blanks` says. */
export function Cloze({ text, style, blanks }: { text: string; style?: StyleProp<TextStyle>; blanks: Blanks }) {
  return <Blocks blocks={readCloze(text, blanks)} style={style} />;
}

type BlocksProps = {
  blocks: Block[];
  style?: StyleProp<TextStyle>;
  /** Called with the width of the first paragraph, if it holds a formula. */
  onFirstWidth?(width: number): void;
};

export function Blocks({ blocks, style, onFirstWidth }: BlocksProps) {
  const colors = useColors();
  return (
    <View style={styles.blocks}>
      {blocks.map((block, i) => {
        switch (block.kind) {
          case 'heading':
            return <Runs key={i} runs={block.runs} style={[style, styles.heading, { fontSize: block.level <= 2 ? 20 : 17 }]} />;
          case 'list':
            return (
              <View key={i} style={styles.list}>
                {block.items.map((item, at) => (
                  <ListItem key={at} item={item} style={style} />
                ))}
              </View>
            );
          case 'quote':
            return (
              <View key={i} style={[styles.quote, { borderColor: colors.border }]}>
                <Blocks blocks={block.blocks} style={style} />
              </View>
            );
          case 'code':
            return <Runs key={i} runs={block.runs} style={[style, styles.code, { backgroundColor: colors.chip }]} />;
          case 'table':
            return <Table key={i} header={block.header} rows={block.rows} style={style} />;
          case 'rule':
            return <View key={i} accessible role="separator" accessibilityLabel="Divider" style={[styles.rule, { backgroundColor: colors.border }]} />;
          default:
            return <Runs key={i} runs={block.runs} style={style} onWidth={i === 0 ? onFirstWidth : undefined} />;
        }
      })}
    </View>
  );
}

type Item = Extract<Block, { kind: 'list' }>['items'][number];

function ListItem({ item: { marker, blocks }, style }: { item: Item; style?: StyleProp<TextStyle> }) {
  const [width, setWidth] = useState(Infinity);
  const first = blocks[0];
  const lineHeight = useBesideLine(first?.kind === 'paragraph' ? first.runs : [], style, width);
  return (
    <View testID="list-item" style={styles.item}>
      <Text lineHeight={lineHeight} style={style}>
        {marker}
      </Text>
      <View style={styles.itemText}>
        <Blocks blocks={blocks} style={style} onFirstWidth={setWidth} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  blocks: {
    gap: 10,
  },
  code: {
    fontFamily: 'Courier',
    borderRadius: 4,
  },
  heading: {
    fontFamily: fonts.heading,
  },
  list: {
    gap: 6,
  },
  item: {
    flexDirection: 'row',
    gap: 8,
    paddingLeft: 4,
  },
  itemText: {
    flex: 1,
  },
  quote: {
    borderLeftWidth: 3,
    paddingLeft: 12,
  },
  rule: {
    height: 1,
    marginVertical: 4,
  },
});

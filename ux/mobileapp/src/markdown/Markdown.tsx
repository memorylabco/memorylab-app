import { withoutBegun } from '@memorylab/core/formulas';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';

import { fonts, useColors } from '@/theme';
import { drawingOf, FormulaBlock, FormulaInLine, sizeOf } from './Formula';
import { readCloze, readMarkdown, type Blanks, type Block, type FormulaRun, type Run } from './read';
import { Table } from './Table';
import type { Typeset } from './typeset';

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

function Blocks({ blocks, style }: { blocks: Block[]; style?: StyleProp<TextStyle> }) {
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
                  <View key={at} testID="list-item" style={styles.item}>
                    <Text style={style}>{item.marker}</Text>
                    <View style={styles.itemText}>
                      <Blocks blocks={item.blocks} style={style} />
                    </View>
                  </View>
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
            return <Runs key={i} runs={block.runs} style={style} />;
        }
      })}
    </View>
  );
}

const isBlank = (run: Run) => 'text' in run && !run.text.trim();

/** The runs of a line between two formulas on lines of their own, without the space at its ends. */
function trimmed(runs: Run[]): Run[] {
  const from = runs.findIndex((run) => !isBlank(run));
  if (from === -1) return [];
  const kept = runs.slice(from, runs.findLastIndex((run) => !isBlank(run)) + 1);
  return kept.map((run, at) => {
    if (!('text' in run)) return run;
    const text = at === 0 ? run.text.trimStart() : run.text;
    return { ...run, text: at === kept.length - 1 ? text.trimEnd() : text };
  });
}

const spoken = (run: Run) => ('text' in run ? run.text : 'tex' in run ? run.tex : `Blank ${run.blank}`);

// How far the middle of a line is above its baseline, as a share of the text's size, in both of the app's fonts.
const MIDDLE = 0.4;

export function Runs({ runs, style }: { runs: Run[]; style?: StyleProp<TextStyle> }) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(Infinity);
  const { fontSize = 16, lineHeight = fontSize * 1.5, color = colors.ink } = StyleSheet.flatten(style) ?? {};
  const scaled = fontSize * fontScale;

  const isAlone = (run: Run): run is FormulaRun => {
    const drawing = 'tex' in run && drawingOf(run);
    return Boolean(drawing) && ((run as FormulaRun).display || sizeOf(drawing as Typeset, scaled).width > width);
  };
  const lines: (Run[] | FormulaRun)[] = [];
  for (const run of runs) {
    const last = lines.at(-1);
    if (isAlone(run)) lines.push(run);
    else if (Array.isArray(last)) last.push(run);
    else lines.push([run]);
  }

  const mark = (run: Run): TextStyle[] => [
    ...(run.bold ? [styles.bold] : []),
    ...(run.italic ? [styles.italic] : []),
    ...(run.underline || run.strike ? [run.underline ? (run.strike ? styles.both : styles.underline) : styles.strike] : []),
    ...(run.code ? [styles.code, { backgroundColor: colors.chip }] : []),
    ...(run.filled ? [{ backgroundColor: colors.accentTint, color: colors.onAccentTint }] : []),
  ];

  const drawn = (run: Run, key: number): ReactNode => {
    if ('blank' in run) return <Blank key={key} number={run.blank} answer={run.answer} />;
    const drawing = 'tex' in run ? drawingOf(run) : undefined;
    if ('tex' in run && drawing) {
      return (
        <FormulaInLine
          key={key}
          tex={run.tex}
          drawing={drawing}
          fontSize={scaled}
          color={run.filled ? colors.onAccentTint : color}
          background={run.filled ? colors.accentTint : undefined}
        />
      );
    }
    const text = 'tex' in run ? run.tex : run.text;
    const marks = mark('tex' in run ? { ...run, code: true } : run);
    if (!marks.length) return text;
    return (
      <Text key={key} style={marks}>
        {text}
      </Text>
    );
  };

  const line = (inLine: Run[], key: number) => {
    const formulas = inLine.filter((run) => 'tex' in run);
    const tallest = formulas.reduce((most, run) => {
      const drawing = drawingOf(run);
      if (!drawing) return most;
      const { above, below } = sizeOf(drawing, fontSize);
      return Math.max(most, 2 * Math.max(above - MIDDLE * fontSize, below + MIDDLE * fontSize));
    }, lineHeight);
    return (
      <Text
        key={key}
        accessibilityLabel={formulas.length ? inLine.map(spoken).join('') : undefined}
        onLayout={formulas.length ? ({ nativeEvent }) => setWidth(nativeEvent.layout.width) : undefined}
        style={[style, tallest > lineHeight && { lineHeight: tallest }]}
      >
        {inLine.map(drawn)}
      </Text>
    );
  };

  if (lines.length === 1 && Array.isArray(lines[0])) return line(lines[0], 0);
  return (
    <View style={styles.lines}>
      {lines.map((entry, i) => {
        if (!Array.isArray(entry)) {
          return (
            <FormulaBlock
              key={i}
              tex={entry.tex}
              drawing={drawingOf(entry)!}
              fontSize={scaled}
              color={entry.filled ? colors.link : color}
              centred={entry.display}
            />
          );
        }
        const kept = trimmed(entry);
        return kept.length ? line(kept, i) : null;
      })}
    </View>
  );
}

function Blank({ number, answer }: { number: number; answer: string }) {
  const colors = useColors();
  return (
    <View
      accessibilityLabel={`Blank ${number}`}
      style={[
        styles.blank,
        {
          width: 24 + Math.max(2, Math.min(10, answer.trim().length)) * 11,
          backgroundColor: colors.chip,
          borderColor: colors.radio,
        },
      ]}
    >
      <Text style={[styles.blankNumber, { color: colors.secondary }]}>{number}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  blocks: {
    gap: 10,
  },
  lines: {
    gap: 6,
  },
  bold: {
    fontFamily: fonts.bodyBold,
  },
  italic: {
    fontStyle: 'italic',
  },
  underline: {
    textDecorationLine: 'underline',
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  both: {
    textDecorationLine: 'underline line-through',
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
  blank: {
    height: 30,
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blankNumber: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
});

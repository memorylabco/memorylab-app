import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Text, useTextScale } from '@/components/Text';
import { fonts, useColors } from '@/theme';
import { drawingOf, FormulaBlock, FormulaInLine, lineHeightFor, sizeOf } from './Formula';
import { trimmed, type FormulaRun, type Run } from './read';

const spoken = (run: Run) => ('text' in run ? run.text : 'tex' in run ? run.tex : `Blank ${run.blank}`);

/** The line height with room for the formulas in a line. */
function tallest(runs: Run[], { fontSize, lineHeight }: { fontSize: number; lineHeight: number }) {
  return runs.reduce((most, run) => {
    const drawing = 'tex' in run ? drawingOf(run) : undefined;
    return drawing ? Math.max(most, lineHeightFor(drawing, fontSize)) : most;
  }, lineHeight);
}

function sizesIn(style: StyleProp<TextStyle>) {
  const { fontSize = 16, lineHeight = fontSize * 1.5 } = StyleSheet.flatten(style) ?? {};
  return { fontSize, lineHeight };
}

const holdsFormula = (runs: Run[]) => runs.some((run) => 'tex' in run);

/** The runs as they are drawn: each line of text, and each formula on a line of its own or too wide for the text's. */
function linesOf(runs: Run[], fontSize: number, width: number): (Run[] | FormulaRun)[] {
  const isAlone = (run: Run): run is FormulaRun => {
    if (!('tex' in run)) return false;
    const drawing = drawingOf(run);
    return drawing !== undefined && (run.display || sizeOf(drawing, fontSize).width > width);
  };
  const lines: (Run[] | FormulaRun)[] = [];
  for (const run of runs) {
    const last = lines.at(-1);
    if (isAlone(run)) lines.push(run);
    else if (Array.isArray(last)) last.push(run);
    else lines.push([run]);
  }
  return lines;
}

/**
 * The line height that puts a list item's marker beside the first line of the item's text, as wide as `Runs` last said
 * it is, if that isn't the text's own.
 */
export function useBesideLine(runs: Run[], style: StyleProp<TextStyle>, width: number): number | undefined {
  const sizes = sizesIn(style);
  const scale = useTextScale({ fontSize: sizes.fontSize });
  const [first] = linesOf(runs, sizes.fontSize * scale, width);
  return Array.isArray(first) && holdsFormula(first) ? tallest(first, sizes) : undefined;
}

// iOS takes a line's height from its first character, and a view in text has none to give.
const NO_WIDTH = '\u200B';

const startsLine = (runs: Run[], at: number) => {
  const before = runs[at - 1];
  return !('text' in runs[at]) && (!before || ('text' in before && before.text.endsWith('\n')));
};

type Props = {
  runs: Run[];
  style?: StyleProp<TextStyle>;
  /** Called with the width of text that holds a formula, once it is known. */
  onWidth?(width: number): void;
};

/** Text with its formatting. A formula on a line of its own, or too wide for this one, splits it. */
export function Runs({ runs, style, onWidth }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(Infinity);
  const { fontSize, lineHeight } = sizesIn(style);
  const scale = useTextScale({ fontSize });
  const { color = colors.ink } = StyleSheet.flatten(style) ?? {};
  const scaled = fontSize * scale;

  const lines = linesOf(runs, scaled, width);
  const measured = (next: number) => {
    setWidth(next);
    onWidth?.(next);
  };

  const mark = (run: Run): TextStyle[] => [
    ...(run.bold ? [styles.bold] : []),
    ...(run.italic ? [styles.italic] : []),
    ...(run.underline || run.strike ? [run.underline ? (run.strike ? styles.both : styles.underline) : styles.strike] : []),
    ...(run.code ? [styles.code, { backgroundColor: colors.chip }] : []),
    ...(run.filled ? [{ backgroundColor: colors.accentTint, color: colors.onAccentTint }] : []),
  ];

  const drawn = (run: Run, key: number, height: number): ReactNode => {
    if ('blank' in run) return <Blank key={key} number={run.blank} answer={run.answer} scale={scale} />;
    const drawing = 'tex' in run ? drawingOf(run) : undefined;
    if ('tex' in run && drawing) {
      return (
        <FormulaInLine
          key={key}
          tex={run.tex}
          drawing={drawing}
          fontSize={scaled}
          lineHeight={height * scale}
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
    const hasFormula = holdsFormula(inLine);
    const height = tallest(inLine, { fontSize, lineHeight });
    return (
      <Text
        key={key}
        accessibilityLabel={hasFormula ? inLine.map(spoken).join('') : undefined}
        onLayout={hasFormula ? ({ nativeEvent }) => measured(nativeEvent.layout.width) : undefined}
        lineHeight={hasFormula ? height : undefined}
        style={style}
      >
        {inLine.flatMap((run, i) => [startsLine(inLine, i) ? NO_WIDTH : null, drawn(run, i, height)])}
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
              color={entry.filled ? colors.onAccentTint : color}
              background={entry.filled ? colors.accentTint : undefined}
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

function Blank({ number, answer, scale }: { number: number; answer: string; scale: number }) {
  const colors = useColors();
  return (
    <View
      accessibilityLabel={`Blank ${number}`}
      style={[
        styles.blank,
        {
          width: (24 + Math.max(2, Math.min(10, answer.trim().length)) * 11) * scale,
          height: 30 * scale,
          backgroundColor: colors.chip,
          borderColor: colors.radio,
        },
      ]}
    >
      <Text maxFontSizeMultiplier={scale} style={[styles.blankNumber, { color: colors.secondary }]}>{number}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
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
  blank: {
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
  code: {
    fontFamily: 'Courier',
    borderRadius: 4,
  },
});

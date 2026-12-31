import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Text, useTextScale } from '@/components/Text';
import { fonts, useColors } from '@/theme';
import { drawingOf, FormulaBlock, FormulaInLine, lineHeightFor, sizeOf } from './Formula';
import type { FormulaRun, Run } from './read';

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

/** The style for a list item's marker that puts it beside the item's first line. */
export function besideLine(runs: Run[], style: StyleProp<TextStyle>): TextStyle {
  const alone = runs.findIndex((run) => 'tex' in run && run.display);
  return { lineHeight: tallest(alone === -1 ? runs : runs.slice(0, alone), sizesIn(style)) };
}

// iOS takes a line's height from its first character, and a view in text has none to give.
const NO_WIDTH = '\u200B';

const startsLine = (runs: Run[], at: number) => {
  const before = runs[at - 1];
  return !('text' in runs[at]) && (!before || ('text' in before && before.text.endsWith('\n')));
};

/** Text with its formatting. A formula on a line of its own, or too wide for this one, splits it. */
export function Runs({ runs, style }: { runs: Run[]; style?: StyleProp<TextStyle> }) {
  const colors = useColors();
  const [width, setWidth] = useState(Infinity);
  const { fontSize, lineHeight } = sizesIn(style);
  const scale = useTextScale({ fontSize });
  const { color = colors.ink } = StyleSheet.flatten(style) ?? {};
  const scaled = fontSize * scale;

  const isAlone = (run: Run): run is FormulaRun => {
    if (!('tex' in run)) return false;
    const drawing = drawingOf(run);
    return drawing !== undefined && (run.display || sizeOf(drawing, scaled).width > width);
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
    const hasFormula = inLine.some((run) => 'tex' in run);
    const height = tallest(inLine, { fontSize, lineHeight });
    return (
      <Text
        key={key}
        accessibilityLabel={hasFormula ? inLine.map(spoken).join('') : undefined}
        onLayout={hasFormula ? ({ nativeEvent }) => setWidth(nativeEvent.layout.width) : undefined}
        style={[style, hasFormula && { lineHeight: height }]}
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

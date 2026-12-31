import { useState } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { useTextScale } from '@/components/Text';
import { fonts, useColors } from '@/theme';
import { drawingOf, sizeOf } from './Formula';
import type { Cell, FormulaRun, Run } from './read';
import { Runs } from './Runs';

const WIDEST = 15;
const NARROWEST = 4;
const PADDING = 10;
const BORDER = 1;
const SMALLER = 0.93;

/** About how wide a character is in the app's fonts, as a share of its size. */
function characterWidth(character: string) {
  if (/[ .,;:'’|!iljI()[\]]/.test(character)) return 0.32;
  if (/[mwMW@%—]/.test(character)) return 0.95;
  if (character.codePointAt(0)! >= 0x1100) return 1.05;
  return /[A-Z\d]/.test(character) ? 0.67 : 0.6;
}

const textWidth = (text: string) => [...text].reduce((width, character) => width + characterWidth(character), 0);

/** The widths of a cell's lines, and of the parts of them that can't be broken, in points. */
function measure(runs: Run[], fontSize: number, formulaWidth: (run: FormulaRun) => number) {
  let line = 0;
  let word = 0;
  const widest = { line: 0, word: 0 };
  const add = (width: number) => {
    line += width;
    word += width;
    widest.line = Math.max(widest.line, line);
    widest.word = Math.max(widest.word, word);
  };
  for (const run of runs) {
    if ('tex' in run) add(formulaWidth(run));
    else if ('blank' in run) add(24 + 10 * 11);
    else {
      for (const piece of run.text.split(/(\s)/)) {
        if (/\s/.test(piece)) word = 0;
        if (piece === '\n') line = 0;
        else add(textWidth(piece) * fontSize);
      }
    }
  }
  return widest;
}

/** Each column's width: as wide as its text, narrowed to fit the space there is, and no narrower than its longest word. */
function columnWidths(columns: { line: number; word: number }[], fontSize: number, available: number): number[] {
  const around = 2 * PADDING + 2 * BORDER;
  const least = columns.map(({ word }) => Math.ceil(Math.max(word, NARROWEST * fontSize) + around));
  const most = columns.map(({ line }, at) => Math.max(Math.ceil(Math.min(line, WIDEST * fontSize) + around), least[at]));
  const sum = (widths: number[]) => widths.reduce((total, width) => total + width, 0);
  const [narrow, wide] = [sum(least), sum(most)];
  if (!Number.isFinite(available) || narrow > available) return most;
  if (wide <= available) return most.map((width) => (width * available) / wide);
  return least.map((width, at) => width + ((most[at] - width) * (available - narrow)) / (wide - narrow));
}

/** A table that fits the space there is, or scrolls sideways where its columns can't. */
export function Table({ header, rows, style }: { header: Cell[]; rows: Cell[][]; style?: StyleProp<TextStyle> }) {
  const colors = useColors();
  const [available, setAvailable] = useState(Infinity);
  const all = [header, ...rows];

  const { fontSize: around = 16, lineHeight } = StyleSheet.flatten(style) ?? {};
  const fontSize = around * SMALLER;
  const scale = useTextScale({ fontSize });
  const cellStyle = [style, { fontSize, lineHeight: lineHeight && Math.max(lineHeight * SMALLER, fontSize * 1.45), letterSpacing: 0 }];
  const scaled = fontSize * scale;
  const formulaWidth = (formula: FormulaRun) => {
    const drawing = drawingOf(formula);
    return drawing ? sizeOf(drawing, scaled).width : textWidth(formula.tex) * scaled;
  };
  const columns = header.map((_, column) => {
    const cells = all.map((row) => measure(row[column]?.runs ?? [], scaled, formulaWidth));
    return { line: Math.max(...cells.map(({ line }) => line)), word: Math.max(...cells.map(({ word }) => word)) };
  });
  const widths = columnWidths(columns, scaled, available - 2 * BORDER);

  return (
    <ScrollView horizontal style={styles.scroller} onLayout={({ nativeEvent }) => setAvailable(nativeEvent.layout.width)}>
      <View role="table" style={[styles.table, { borderColor: colors.border }]}>
        {all.map((row, at) => (
          <View key={at} role="row" style={[styles.row, at > 0 && styles.ruled, { borderColor: colors.border }, at === 0 && { backgroundColor: colors.chip }]}>
            {row.map(({ runs, align }, column) => (
              <View
                key={column}
                accessible
                role={at === 0 ? 'columnheader' : 'cell'}
                style={[styles.cell, column > 0 && styles.divided, { width: widths[column], borderColor: colors.border }]}
              >
                <Runs runs={runs} style={[cellStyle, { textAlign: align }, at === 0 && styles.header]} />
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroller: {
    flexGrow: 0,
    flexShrink: 0,
  },
  table: {
    borderWidth: BORDER,
    borderRadius: 8,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
  },
  ruled: {
    borderTopWidth: BORDER,
  },
  cell: {
    paddingHorizontal: PADDING,
    paddingVertical: 7,
  },
  divided: {
    borderLeftWidth: BORDER,
  },
  header: {
    fontFamily: fonts.bodyBold,
  },
});

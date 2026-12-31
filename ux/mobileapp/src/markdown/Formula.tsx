import { Platform, ScrollView, StyleSheet, View, type ColorValue } from 'react-native';
import Svg, { Path, Text as SvgText } from 'react-native-svg';

import { fonts } from '@/theme';
import type { FormulaRun } from './read';
import type { Typeset } from './typeset';

const KEPT = 200;
const drawings = new Map<string, Typeset | undefined>();

function typesetOrNot(tex: string, display: boolean): Typeset | undefined {
  try {
    // MathJax is large, so it runs only once there is a formula to show.
    return (require('./typeset') as typeof import('./typeset')).typeset(tex, display);
  } catch {
    return undefined;
  }
}

/** A formula's drawing, or undefined where MathJax can't read it. */
export function drawingOf({ tex, display }: FormulaRun): Typeset | undefined {
  const key = `${display ? '$$' : '$'}${tex}`;
  if (!drawings.has(key)) {
    if (drawings.size >= KEPT) drawings.clear();
    drawings.set(key, typesetOrNot(tex, display));
  }
  return drawings.get(key);
}

// Some glyphs reach past the space MathJax gives them.
const MARGIN = 60;
// The maths fonts look small beside the app's, as they do in KaTeX, which enlarges its own as much.
const ENLARGED = 1.1;

/** A drawing's size in points beside text of a size. */
export function sizeOf({ width, height, depth }: Typeset, fontSize: number) {
  const scale = (fontSize * ENLARGED) / 1000;
  return { width: (width + 2 * MARGIN) * scale, above: (height + MARGIN) * scale, below: (depth + MARGIN) * scale };
}

type Props = { tex: string; drawing: Typeset; fontSize: number; color: ColorValue; background?: ColorValue };

function Drawing({ tex, drawing, fontSize, color, background }: Props) {
  const { width, above, below } = sizeOf(drawing, fontSize);
  const viewBox = [-MARGIN, -drawing.height - MARGIN, drawing.width + 2 * MARGIN, drawing.height + drawing.depth + 2 * MARGIN].join(' ');
  return (
    <View accessible role="img" accessibilityLabel={tex} style={{ width, height: above + below, backgroundColor: background }}>
      <Svg width={width} height={above + below} viewBox={viewBox}>
        {drawing.paths.map(({ d, fill }, i) => (
          <Path key={i} d={d} fill={fill ?? color} />
        ))}
        {drawing.texts.map(({ text, x, y, size, fill }, i) => (
          <SvgText key={i} x={x} y={y} fontSize={size} fontFamily={fonts.body} fill={fill ?? color}>
            {text}
          </SvgText>
        ))}
      </Svg>
    </View>
  );
}

// How far the middle of a line is above its baseline, and how far its letters go below it, as a share of the text's
// size, in both of the app's fonts.
const MIDDLE = 0.4;
const DESCENT = 0.29;

/** The least line height with room for a drawing, as iOS and Android each place the baseline in a line. */
export function lineHeightFor(drawing: Typeset, fontSize: number) {
  const { above, below } = sizeOf(drawing, fontSize);
  return Math.max(2 * (above - MIDDLE * fontSize), 2 * (below + MIDDLE * fontSize), above - DESCENT * fontSize + 2 * below);
}

// iOS puts a view in text above the bottom of its line by the descent of its default font, Helvetica at 12 points,
// and not on the baseline of the text around it.
const IOS_DESCENT = 2.76;

/** A formula within a line of text. Its box ends at the baseline, and what goes below it is drawn past its box. */
export function FormulaInLine({ lineHeight, ...props }: Props & { lineHeight: number }) {
  const { width, above } = sizeOf(props.drawing, props.fontSize);
  const raised = Platform.OS === 'ios' ? lineHeight / 2 - MIDDLE * props.fontSize - IOS_DESCENT : 0;
  return (
    <View style={{ width, height: above, transform: [{ translateY: -raised }] }}>
      <Drawing {...props} />
    </View>
  );
}

/** A formula on a line of its own, which scrolls sideways where it is wider than the text around it. */
export function FormulaBlock({ centred, ...props }: Props & { centred: boolean }) {
  return (
    <ScrollView horizontal style={styles.scroller} contentContainerStyle={[styles.content, centred && styles.centred]}>
      <Drawing {...props} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroller: {
    flexGrow: 0,
    flexShrink: 0,
  },
  content: {
    minWidth: '100%',
  },
  centred: {
    justifyContent: 'center',
  },
});

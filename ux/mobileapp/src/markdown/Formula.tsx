import { ScrollView, StyleSheet, View, type ColorValue } from 'react-native';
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

type Props = { tex: string; drawing: Typeset; fontSize: number; color: ColorValue };

function Drawing({ tex, drawing, fontSize, color }: Props) {
  const { width, above, below } = sizeOf(drawing, fontSize);
  const viewBox = [-MARGIN, -drawing.height - MARGIN, drawing.width + 2 * MARGIN, drawing.height + drawing.depth + 2 * MARGIN].join(' ');
  return (
    <View accessible role="img" accessibilityLabel={tex} style={{ width, height: above + below }}>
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

/** A formula within a line of text, moved down from where the phone puts a view in text to the text's baseline. */
export function FormulaInLine({ background, ...props }: Props & { background?: ColorValue }) {
  const { below } = sizeOf(props.drawing, props.fontSize);
  return (
    <View style={{ transform: [{ translateY: below }], backgroundColor: background }}>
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

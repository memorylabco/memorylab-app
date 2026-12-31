import type { LiteElement } from 'mathjax-full/js/adaptors/lite/Element.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import 'mathjax-full/js/input/tex/braket/BraketConfiguration.js';
import 'mathjax-full/js/input/tex/cancel/CancelConfiguration.js';
import 'mathjax-full/js/input/tex/color/ColorConfiguration.js';
import 'mathjax-full/js/input/tex/configmacros/ConfigMacrosConfiguration.js';
import 'mathjax-full/js/input/tex/mathtools/MathtoolsConfiguration.js';
import 'mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js';
import 'mathjax-full/js/input/tex/textmacros/TextMacrosConfiguration.js';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { SVG } from 'mathjax-full/js/output/svg.js';

import { macros } from './macros';

/** A formula as shapes to draw, in thousandths of its text's size, with y down from its baseline. */
export type Typeset = {
  width: number;
  /** Above the baseline. */
  height: number;
  /** Below the baseline. */
  depth: number;
  /** No `fill` is the text's own colour. */
  paths: { d: string; fill?: string }[];
  /** Characters the maths fonts lack, for the phone's own font. */
  texts: { text: string; x: number; y: number; size: number; fill?: string }[];
};

// Android draws a formula into a bitmap of its whole size.
const MOST_WIDE = 200_000;
const MOST_TALL = 50_000;

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

const newDocument = () =>
  mathjax.document('', {
    InputJax: new TeX({
      packages: ['base', 'ams', 'boldsymbol', 'braket', 'cancel', 'color', 'configmacros', 'mathtools', 'newcommand', 'textmacros'],
      macros,
      formatError: (_: unknown, error: Error) => {
        throw error;
      },
    }),
    OutputJax: new SVG({ fontCache: 'none' }),
  });

const shared = newDocument();

// A document keeps the commands its formulas define, so a formula that defines one has a document to itself.
const DEFINES = /\\(?:def|let|(?:re|provide)?newcommand|renewcommand|(?:re)?newenvironment|DeclareMathOperator|DeclarePairedDelimiter\w*)(?![A-Za-z])/;

// MathJax sets a tag against the page's right edge, and here it follows its line.
const withTagsInLine = (tex: string) =>
  tex.replace(/\\tag(\*?)\s*\{([^{}]*)\}/g, (_, bare: string, tag: string) => `\\qquad\\text{${bare ? tag : `(${tag})`}}`);

/** A scale and a move: the only transforms MathJax gives its output here. */
type Place = { sx: number; sy: number; x: number; y: number };
type Box = { left: number; right: number; top: number; bottom: number };
type Point = [x: number, y: number];

function placed(place: Place, transform: string | undefined): Place {
  let { sx, sy, x, y } = place;
  for (const [, name, values] of (transform ?? '').matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [a, b] = values.split(/[\s,]+/).map(Number);
    if (name === 'translate') {
      x += sx * a;
      y += sy * (b ?? 0);
    } else if (name === 'scale') {
      sx *= a;
      sy *= b ?? a;
    } else throw new Error(`Unknown transform ${name}`);
  }
  return { sx, sy, x, y };
}

const within = (value: number, from: number, to: number) => Math.min(Math.max(value, from), to);

/** A glyph's path in place. MathJax cuts the bar it stretches a bracket or an arrow with to a box, as `cut` does. */
function placedPath(d: string, place: Place, cut: Box | undefined): string {
  const x = (value: number) => Math.round(cut ? within(place.x + place.sx * value, cut.left, cut.right) : place.x + place.sx * value);
  const y = (value: number) => Math.round(cut ? within(place.y + place.sy * value, cut.top, cut.bottom) : place.y + place.sy * value);
  return d.replace(/([A-Za-z])([^A-Za-z]*)/g, (_, command: string, values: string) => {
    const numbers = (values.match(/-?[\d.]+/g) ?? []).map(Number);
    if (command === 'H') return `H${numbers.map(x).join(' ')}`;
    if (command === 'V') return `V${numbers.map(y).join(' ')}`;
    if (!'MLQTZ'.includes(command)) throw new Error(`Unknown path command ${command}`);
    return command + numbers.map((value, at) => (at % 2 ? y(value) : x(value))).join(' ');
  });
}

const DASH = 140;

function dashes([x1, y1]: Point, [x2, y2]: Point): [Point, Point][] {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const at = (distance: number): Point => [x1 + ((x2 - x1) * distance) / length, y1 + ((y2 - y1) * distance) / length];
  return Array.from({ length: Math.ceil(length / (2 * DASH)) }, (_, i) => [at(2 * i * DASH), at(Math.min((2 * i + 1) * DASH, length))]);
}

/** A line as the outline of its stroke. */
function stroked([x1, y1]: Point, [x2, y2]: Point, width: number): Point[] {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const dx = ((y1 - y2) / length) * (width / 2);
  const dy = ((x2 - x1) / length) * (width / 2);
  return [
    [x1 + dx, y1 + dy],
    [x2 + dx, y2 + dy],
    [x2 - dx, y2 - dy],
    [x1 - dx, y1 - dy],
  ];
}

const isElement = (node: unknown): node is LiteElement => typeof (node as LiteElement).attributes === 'object';

/** The shapes in MathJax's SVG, with each colour's glyphs as one path, so a formula is a few native views and not one for each glyph. */
function shapesIn(root: LiteElement): Pick<Typeset, 'paths' | 'texts'> {
  const glyphs = new Map<string | undefined, string>();
  const paths: Typeset['paths'] = [];
  const texts: Typeset['texts'] = [];

  const draw = (node: LiteElement, parent: Place, inherited: string | undefined, cut: Box | undefined) => {
    const { attributes, children, kind } = node;
    const number = (name: string, otherwise = 0) => (attributes[name] === undefined ? otherwise : Number.parseFloat(attributes[name]));
    // MathJax's black is a rule in no colour of its own, and the text can be white.
    const own = attributes.fill as string | undefined;
    const fill = own === undefined || own === 'none' ? inherited : own === 'currentColor' || own === 'black' ? undefined : own;
    let place = placed(parent, attributes.transform);
    const polygon = (points: Point[]) => {
      const corners = points.map(([x, y]) => `${Math.round(place.x + place.sx * x)} ${Math.round(place.y + place.sy * y)}`);
      paths.push({ d: `M${corners.join('L')}Z`, fill });
    };
    const lines = (...ends: [Point, Point][]) => ends.forEach(([from, to]) => polygon(stroked(from, to, number('stroke-width', 70))));

    switch (kind) {
      case 'path':
        glyphs.set(fill, (glyphs.get(fill) ?? '') + placedPath(attributes.d, place, cut));
        return;
      case 'rect': {
        const [x, y] = [number('x'), number('y')];
        const [right, top] = [x + number('width'), y + number('height')];
        const corners: Point[] = [[x, y], [right, y], [right, top], [x, top]];
        if (own === 'none' || attributes['data-frame']) lines(...corners.map((corner, at): [Point, Point] => [corner, corners[(at + 1) % 4]]));
        else polygon(corners);
        return;
      }
      case 'line': {
        const ends: [Point, Point] = [[number('x1'), number('y1')], [number('x2'), number('y2')]];
        if (/mjx-(dashed|dotted)/.test(attributes.class ?? '')) lines(...dashes(...ends));
        else lines(ends);
        return;
      }
      case 'polygon':
        polygon((attributes.points as string).split(' ').map((point) => point.split(',').map(Number) as Point));
        return;
      case 'text':
        texts.push({ text: adaptor.textContent(node), x: place.x, y: place.y, size: number('font-size') * Math.abs(place.sx), fill });
        return;
      case 'svg': {
        const [left, bottom, width, height] = (attributes.viewBox as string).split(' ').map(Number);
        place = { ...place, x: place.x + place.sx * (number('x') - left), y: place.y + place.sy * (number('y') - bottom) };
        const xs = [place.x + place.sx * left, place.x + place.sx * (left + width)];
        const ys = [place.y + place.sy * bottom, place.y + place.sy * (bottom + height)];
        cut = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
        break;
      }
    }
    for (const child of children) if (isElement(child)) draw(child, place, fill, cut);
  };

  for (const child of root.children) if (isElement(child)) draw(child, { sx: 1, sy: 1, x: 0, y: 0 }, undefined, undefined);
  return { paths: [...paths, ...[...glyphs].map(([fill, d]) => ({ d, fill }))], texts };
}

/** The formula as MathJax sets it. Throws when it can't read the TeX. */
export function typeset(tex: string, display: boolean): Typeset {
  const page = DEFINES.test(tex) ? newDocument() : shared;
  const container = page.convert(withTagsInLine(tex), { display }) as LiteElement;
  const svg = container.children.find((child) => isElement(child) && child.kind === 'svg') as LiteElement;
  const [, top, width, tall] = (svg.attributes.viewBox as string).split(' ').map(Number);
  if (width > MOST_WIDE || tall > MOST_TALL) throw new Error('The formula is too large to draw');
  return { width, height: -top, depth: tall + top, ...shapesIn(svg) };
}

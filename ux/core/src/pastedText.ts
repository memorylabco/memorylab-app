// The parts of the DOM this reads and changes, as the browser, the phone's page and the tests each provide it.
type PastedNode = {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  parentNode: PastedNode | null;
  previousSibling: PastedNode | null;
  nextSibling: PastedNode | null;
  childNodes: ArrayLike<PastedNode>;
};
type PastedElement = PastedNode & {
  getAttribute: (name: string) => string | null;
  querySelector: (selector: string) => PastedElement | null;
  querySelectorAll: (selector: string) => ArrayLike<PastedElement>;
  closest: (selector: string) => PastedElement | null;
  before: (...added: string[]) => void;
  replaceWith: (...added: string[]) => void;
  remove: () => void;
};
/** The HTML a person pastes, parsed. */
export type Pasted = PastedNode & Pick<PastedElement, 'querySelector' | 'querySelectorAll'>;
/** A `<table>` in it. */
export type PastedTable = PastedElement & { rows: ArrayLike<{ cells: ArrayLike<PastedElement & { colSpan: number; rowSpan: number }> }> };

const TEXT = 3;

const pairs = (from: string, to: string) => {
  const characters = [...to];
  return new Map([...from].map((character, index) => [character, characters[index]!]));
};

const RAISED = pairs(
  '0123456789+-−–=()abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVWβγδφχθ',
  '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂᵝᵞᵟᵠᵡᶿ',
);
const LOWERED = pairs('0123456789+-−–=()aehijklmnoprstuvxβγρφχ', '₀₁₂₃₄₅₆₇₈₉₊₋₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓᵦᵧᵨᵩᵪ');
// Marks that stand high already, and the commas between citations.
for (const mark of ',′″’*†‡°™®©§¶ªº⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ') RAISED.set(mark, mark);

// The letters and signs of the fonts Word still draws symbols with.
const SYMBOL_FONT = pairs(
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ£³¹´±¥®¬«Þ»Öåò¶',
  'αβχδεφγηιϕκλμνοπθρστυϖωξψζΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ≤≥≠×±∞→←↔⇒≈√∑∫∂',
);
const WINGDINGS = pairs('àßóèüûØ§', '→←↔➔✓✗➢▪');

const isElement = (node: PastedNode | null): node is PastedElement => node?.nodeType === 1;
const styleOf = (element: PastedElement) => element.getAttribute('style') ?? '';
const all = (root: Pasted, selector: string) => Array.from(root.querySelectorAll(selector));

function textNodes(node: PastedNode): PastedNode[] {
  if (node.nodeType === TEXT) return [node];
  return Array.from(node.childNodes).flatMap(textNodes);
}

const BLOCKS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'TD', 'TH', 'TR', 'TABLE', 'BLOCKQUOTE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BR']);

// The character beside an element on the same line, past any spaces if asked, or none.
function beside(element: PastedNode, side: 'previousSibling' | 'nextSibling', pastSpaces = false): string {
  for (let node: PastedNode | null = element; node && !BLOCKS.has(node.nodeName); node = node.parentNode) {
    for (let sibling = node[side]; sibling; sibling = sibling[side]) {
      if (BLOCKS.has(sibling.nodeName)) return '';
      const text = sibling.nodeType === TEXT || isElement(sibling) ? (sibling.textContent ?? '') : '';
      const characters = [...(pastSpaces ? text.trim() : text)];
      if (characters.length) return characters[side === 'nextSibling' ? 0 : characters.length - 1]!;
    }
  }
  return '';
}

function setTexts(element: PastedNode, change: (text: string) => string) {
  for (const node of textNodes(element)) node.textContent = change(node.textContent ?? '');
}

// Wraps the element's text, inside its formatting.
function wrap(element: PastedNode, before: string, after: string) {
  const nodes = textNodes(element).filter((node) => node.textContent);
  const [first] = nodes;
  const last = nodes[nodes.length - 1];
  if (!first || !last) return;
  first.textContent = before + first.textContent;
  last.textContent += after;
}

type Shift = 'raised' | 'lowered';

function shiftOf(element: PastedElement): Shift | null {
  if (element.nodeName === 'SUP') return 'raised';
  if (element.nodeName === 'SUB') return 'lowered';
  if (BLOCKS.has(element.nodeName)) return null;
  const style = styleOf(element);
  const [, align] = /vertical-align:\s*(super|sub)\b/i.exec(style) ?? [];
  if (align) return align.toLowerCase() === 'super' ? 'raised' : 'lowered';
  const raise = parseFloat(/mso-text-raise:\s*([-+]?[\d.]+)/i.exec(style)?.[1] ?? '0');
  return raise > 0 ? 'raised' : raise < 0 ? 'lowered' : null;
}

// Spaces around an operator, which a power has no room for.
const withoutLooseSpaces = (text: string) => text.replace(/\s*([+\-−–=()])\s*/g, '$1');

// Such as [1] or [note 2], which points to a source.
const isCitation = (element: PastedElement, text: string) =>
  /^\[[^\]]*\]$/.test(text) &&
  (/^\[\d[\d\s,–-]*\]$/.test(text) || /reference|template/i.test(element.getAttribute('class') ?? '') || !!element.querySelector('a') || !!element.closest('a'));

function writeShifted(element: PastedElement, shift: Shift, nested: boolean) {
  const text = withoutLooseSpaces((element.textContent ?? '').trim());
  if (!text || isCitation(element, text)) return;
  const characters = shift === 'raised' ? RAISED : LOWERED;
  if (!nested && [...text].every((character) => characters.has(character))) {
    setTexts(element, (part) => [...part.replace(/\s/g, '')].map((character) => characters.get(character)).join(''));
    return;
  }
  // A line of small print, not a power of anything.
  if (!beside(element, 'previousSibling', true)) return;
  const mark = shift === 'raised' ? '^' : '_';
  const bare = [...text].length === 1 && !/[\p{L}\p{N}]/u.test(beside(element, 'nextSibling'));
  wrap(element, bare ? mark : `${mark}(`, bare ? '' : ')');
}

function shiftsAsText(root: Pasted) {
  const shifted = new Map<PastedElement, Shift>();
  for (const element of all(root, '*')) {
    const shift = shiftOf(element);
    const parent = element.parentNode;
    // Word and Google Docs can mark the same text twice.
    if (shift && !(isElement(parent) && shifted.get(parent) === shift && parent.textContent === element.textContent)) shifted.set(element, shift);
  }
  // A charge above its number is drawn on two lines, in an element of their own.
  for (const [element, shift] of shifted) {
    const { nextSibling, parentNode } = element;
    const below = nextSibling?.nodeName === 'BR' ? nextSibling.nextSibling : null;
    const stacked = isElement(below) && shifted.has(below) && shifted.get(below) !== shift;
    if (stacked && parentNode && !BLOCKS.has(parentNode.nodeName) && parentNode.textContent?.trim() === `${element.textContent}${below.textContent}`.trim()) {
      (nextSibling as PastedElement).remove();
    }
  }
  const within = (element: PastedElement) => {
    for (let parent = element.parentNode; isElement(parent); parent = parent.parentNode) if (shifted.has(parent)) return true;
    return false;
  };
  for (const [element, shift] of [...shifted].reverse()) writeShifted(element, shift, within(element));
}

// Markdown reads a backslash before punctuation as an escape, so these are written with TeX's words for them.
const TEX_WORDS: Record<string, string> = {
  '{': 'lbrace', '}': 'rbrace', ',': 'thinspace', ':': 'medspace', ';': 'thickspace', '!': 'negthinspace', '|': 'Vert',
  '%': 'char37', '&': 'char38', '#': 'char35', $: 'char36', _: 'char95', '\\': 'cr',
};
const texForMarkdown = (tex: string) =>
  tex
    .replace(/\\\\\s*\[[^\]]*\]/g, '\\\\')
    .replace(/\\([{},:;!|%&#$_\\])(?=(\s*[A-Za-z\d])?)/g, (_, character: string, next?: string) => `\\${TEX_WORDS[character]}${next && !/^\s/.test(next) ? ' ' : ''}`)
    .replace(/\*/g, '\\ast ')
    .replace(/\s+/g, ' ')
    .trim();

const ACCENTS: Record<string, string> = { '¯': 'overline', '‾': 'overline', '^': 'hat', '→': 'vec', '⃗': 'vec', '˙': 'dot', '¨': 'ddot', '~': 'tilde' };
const FUNCTIONS = new Set(['log', 'ln', 'lg', 'exp', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'dim', 'ker', 'deg']);
const texText = (text: string) => text.replace(/[{}%&#$_]/g, (character) => `\\${TEX_WORDS[character]} `).replace(/−/g, '-');

function fenced(node: PastedElement, parts: string[]): string {
  const separators = (node.getAttribute('separators') ?? ',').replace(/\s/g, '');
  const inside = parts.map((part, at) => (at === 0 ? part : (separators[at - 1] ?? separators.slice(-1)) + part)).join('');
  return texText(node.getAttribute('open') ?? '(') + inside + texText(node.getAttribute('close') ?? ')');
}

/** MathML as TeX. */
function texOf(node: PastedNode): string {
  const children = Array.from(node.childNodes).filter(isElement);
  const text = (node.textContent ?? '').replace(/[\u2061-\u2064]/g, '').trim();
  const parts = children.map(texOf);
  const [, second = '', third = ''] = parts;
  // TeX takes one power or index of each thing, so one that has its own is grouped.
  const first = /[\^_]/.test(parts[0] ?? '') ? `{${parts[0]}}` : (parts[0] ?? '');
  switch (node.nodeName.toLowerCase()) {
    case 'annotation':
    case 'annotation-xml':
      return '';
    case 'mi':
      if (FUNCTIONS.has(text)) return `\\${text} `;
      return /^[A-Za-z]{2,}$/.test(text) ? `\\mathrm{${text}}` : texText(text);
    case 'mtext':
      return text ? `\\text{${texText(node.textContent ?? '')}}` : ' ';
    case 'mspace':
      return ' ';
    case 'msup':
      return `${first}^{${second}}`;
    case 'msub':
    case 'munder':
      return `${first}_{${second}}`;
    case 'msubsup':
    case 'munderover':
      return `${first}_{${second}}^{${third}}`;
    case 'mover':
      return ACCENTS[second.trim()] ? `\\${ACCENTS[second.trim()]}{${first}}` : `\\overset{${second}}{${first}}`;
    case 'mfrac':
      return `\\frac{${first}}{${second}}`;
    case 'msqrt':
      return `\\sqrt{${parts.join('')}}`;
    case 'mroot':
      return `\\sqrt[${second}]{${first}}`;
    case 'mfenced':
      return fenced(node as PastedElement, parts);
    case 'mtable':
      return `\\begin{matrix}${parts.join('\\cr ')}\\end{matrix}`;
    case 'mtr':
      return parts.join('&');
    default:
      return parts.length ? parts.join('') : texText(text);
  }
}

function formula(math: PastedElement): string {
  const written = math.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
  return texForMarkdown(written ?? '') || texOf(math).replace(/\s+/g, ' ').trim();
}

function writeFormula(drawn: PastedElement, tex: string, display: boolean) {
  // A letter or a number alone reads the same as text.
  if (!/[\\^_]/.test(tex)) return drawn.replaceWith(tex);
  const dollars = display ? '$$' : '$';
  // A dollar sign beside a letter or a number is money.
  const before = /[\p{L}\p{N}]/u.test(beside(drawn, 'previousSibling')) ? ' ' : '';
  const after = /[\p{L}\p{N}]/u.test(beside(drawn, 'nextSibling')) ? ' ' : '';
  drawn.replaceWith(`${before}${dollars}${tex}${dollars}${after}`);
}

/** An image of a formula that says which. */
export const FORMULA_IMAGE = 'img[class*="math" i][alt]:not([alt=""])';

function formulasAsText(root: Pasted) {
  for (const drawing of all(root, 'mjx-container')) {
    if (drawing.querySelector('math')) continue;
    const { previousSibling } = drawing;
    // Its MathML comes just before it, hidden, where the page and the browser give it.
    if (isElement(previousSibling) && (previousSibling.nodeName.toLowerCase() === 'math' || previousSibling.querySelector('math'))) drawing.remove();
    else drawing.replaceWith('[formula]');
  }
  for (const math of all(root, 'math')) {
    const drawn = math.closest('.katex-display') ?? math.closest('.katex, mjx-container, .mwe-math-element') ?? math;
    const hidden = drawn.parentNode;
    const display = math.getAttribute('display') === 'block' || math.closest('.katex-display') !== null;
    const whole = isElement(hidden) && /display:\s*none/i.test(styleOf(hidden)) && hidden.textContent === drawn.textContent ? hidden : drawn;
    writeFormula(whole, formula(math), display);
  }
  for (const image of all(root, FORMULA_IMAGE)) writeFormula(image, texForMarkdown(image.getAttribute('alt') ?? ''), false);
}

const isOneTerm = (text: string) => /^(?:[\d.,]+|[\p{L}])$/u.test(text.trim());

function barsAsText(root: Pasted) {
  for (const element of all(root, '[style*="overline"]')) {
    // A line over a digit says it repeats.
    if (/text-decoration(?:-line)?:[^;]*overline/i.test(styleOf(element))) setTexts(element, (text) => text.replace(/[\p{L}\p{N}]/gu, '$&\u0305'));
  }
  for (const element of all(root, '[style*="border-top"]')) {
    if (beside(element, 'previousSibling') === '√' && !isOneTerm(element.textContent ?? '')) wrap(element, '(', ')');
  }
  for (const part of all(root, '.sfrac .num, .sfrac .den, .frac .num, .frac .den')) {
    if (/[\s+\-−–=/]/.test((part.textContent ?? '').trim())) wrap(part, '(', ')');
  }
}

function symbolsAsText(root: Pasted) {
  for (const element of all(root, '[style*="font-family"]')) {
    const [, font = ''] = /(?:^|;)\s*font-family:\s*["']?(\w+)/i.exec(styleOf(element)) ?? [];
    const symbols = { symbol: SYMBOL_FONT, wingdings: WINGDINGS }[font.toLowerCase()];
    // Word also gives these characters their place in the font, among Unicode's private ones.
    const plain = (character: string) => (/[\uF020-\uF0FF]/.test(character) ? String.fromCharCode(character.charCodeAt(0) - 0xf000) : character);
    if (symbols) setTexts(element, (text) => [...text].map((character) => symbols.get(plain(character)) ?? character).join(''));
  }
}

const HOLDS_MEANING = /<su[bp]\b|<caption\b|vertical-align:\s*su|mso-text-raise|<math\b|mjx-|class=(?:"[^"]*|'[^']*|[^\s>]*)math|overline|√|&radic;|\bs?frac\b|font-family:\s*["']?(?:symbol|wingdings)|display:\s*none/i;

/** Whether pasted HTML shows anything by where or how it is drawn that its text alone doesn't say. */
export const isDrawn = (html: string) => HOLDS_MEANING.test(html);

/** Writes what pasted HTML shows by raising, lowering or drawing text into the text itself, so `10<sup>23</sup>` isn't 1023. */
export function writeAsText(root: Pasted) {
  for (const unseen of all(root, 'style, script, title')) unseen.remove();
  symbolsAsText(root);
  formulasAsText(root);
  // A drawn table has nowhere for its caption.
  for (const caption of all(root, 'table > caption')) {
    caption.closest('table')?.before(caption.textContent ?? '');
    caption.remove();
  }
  for (const hidden of all(root, '[style*="display"]')) if (/(?:^|;)\s*display:\s*none/i.test(styleOf(hidden))) hidden.remove();
  barsAsText(root);
  shiftsAsText(root);
}

const lineOf = (node: PastedNode): string => {
  if (node.nodeType === TEXT) return node.textContent ?? '';
  const text = Array.from(node.childNodes, lineOf).join('');
  return BLOCKS.has(node.nodeName) ? ` ${text} ` : text;
};

/** A pasted table's cells in rows and columns, with none wherever a cell reaches across from the left or above. */
export function tableGrid<Cell extends PastedElement & { colSpan: number; rowSpan: number }>(table: {
  rows: ArrayLike<{ cells: ArrayLike<Cell> }>;
}): (Cell | null)[][] {
  const rows: (Cell | null)[][] = [];
  Array.from(table.rows).forEach((row, at) => {
    const cells = (rows[at] ??= []);
    let column = 0;
    for (const cell of Array.from(row.cells)) {
      while (cells[column] !== undefined) column += 1;
      for (let down = 0; down < Math.max(1, Math.min(cell.rowSpan, table.rows.length - at)); down += 1) {
        const reached = (rows[at + down] ??= []);
        for (let across = 0; across < Math.max(1, cell.colSpan); across += 1) reached[column + across] = down + across === 0 ? cell : null;
      }
    }
  });
  const width = Math.max(0, ...rows.map((row) => row.length));
  return rows.filter((row) => row.length > 0).map((row) => Array.from({ length: width }, (_, column) => row[column] ?? null));
}

/** A pasted table's rows of cell text. */
export const tableRows = (table: PastedTable): string[][] => tableGrid(table).map((row) => row.map((cell) => (cell ? lineOf(cell).trim() : '')));

import { createDocument, type Database } from '@memorylab/storage';
import { Dimensions, Platform, StyleSheet } from 'react-native';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { androidGrown, user } from './test/fakes';
import { cleanup, fireEvent, renderRouter, screen, within } from './test/router';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
});

afterEach(() => {
  jest.restoreAllMocks();
});

type Fields = { content?: string; flashcard?: Record<string, string>; cloze?: { text: string } };
type Element = ReturnType<typeof screen.getByText>;

async function openCard(fields: Fields, card: 'recall' | 'flashcard' | 'cloze' = 'recall') {
  createDocument(db, { id: 'n1', userId: user.id, contentType: 'note', title: 'Card', content: '', ...fields });
  await renderRouter('./src/app', { initialUrl: `/revision?note=n1&card=${card}` });
}

async function reveal() {
  await fireEvent.press(screen.getByRole('button', { name: /^(Show answer|Reveal answers|Show note)$/ }));
}

async function showNote(markdown: string) {
  await openCard({ content: markdown });
  await reveal();
}

const { get } = Dimensions;

function setTextSize(fontScale: number) {
  jest.spyOn(Dimensions, 'get').mockImplementation((dim) => (dim === 'window' ? { ...get(dim), fontScale } : get(dim)));
}

const formulas = () => screen.queryAllByRole('img').map((formula) => formula.props.accessibilityLabel as string);
const ancestors = (element: Element): Element[] => (element.parent ? [element.parent, ...ancestors(element.parent)] : []);
const scrollsSideways = (element: Element) => ancestors(element).some((parent) => parent.props.horizontal === true);
const texts = (role: 'cell' | 'columnheader') =>
  screen.getAllByRole(role).map((cell) => within(cell).queryAllByText(/./).map((text) => text.children.filter((child) => typeof child === 'string').join('')).join(''));

test('a card shows a table as a table that scrolls sideways, its cells formatted', async () => {
  await showNote('Compare:\n\n| War | Years |\n| --- | ---: |\n| **First** | 264–241 BC<br>23 years |\n| Second | See [[Hannibal]] |\n\nRome won.');

  expect(texts('columnheader')).toEqual(['War', 'Years']);
  expect(screen.getAllByRole('cell')).toHaveLength(4);
  expect(screen.getByText('First')).toBeVisible();
  expect(screen.getByText('264–241 BC\n23 years')).toBeVisible();
  expect(screen.getByText('See Hannibal')).toBeVisible();
  expect(scrollsSideways(screen.getByText('Second'))).toBe(true);
  expect(scrollsSideways(screen.getByText('Rome won.'))).toBe(false);
  expect(screen.queryByText(/---|\|/)).toBeNull();
});

test('a card shows a divider as a line, and a list inside another indented under it with its own marker', async () => {
  await showNote('1. Heat\n2. Fry\n   - Oil first\n     - Not olive\n   - Then eggs\n\n---\n\nServe.');

  expect(screen.getByRole('separator')).toBeVisible();
  expect(screen.queryByText(/---/)).toBeNull();
  expect(screen.getByText('2.')).toBeVisible();
  expect(screen.getAllByText('◦')).toHaveLength(2);
  expect(screen.getAllByText(/^▪/)).toHaveLength(1);
  const depth = (text: string) => ancestors(screen.getByText(text)).filter((parent) => parent.props.testID === 'list-item').length;
  expect(['Fry', 'Oil first', 'Not olive', 'Then eggs', 'Serve.'].map(depth)).toEqual([1, 2, 3, 2, 0]);
});

test('a card shows a list the editor saved two spaces in under a number as nested, with its own numbers', async () => {
  await showNote('1. Heat\n  1. Fill\n  2. Boil\n2. Pour');

  const depth = (text: string) => ancestors(screen.getByText(text)).filter((parent) => parent.props.testID === 'list-item').length;
  expect(['Heat', 'Fill', 'Boil', 'Pour'].map(depth)).toEqual([1, 2, 2, 1]);
  expect(screen.getAllByText(/^\d\.$/).map((marker) => marker.children[0])).toEqual(['1.', '1.', '2.', '2.']);
});

test.each([
  ['in a sentence', 'Take \\(\\alpha_1\\) and $b_2$, and $$c_3$$.', ['\\alpha_1', 'b_2', 'c_3']],
  ['on lines of their own', 'So:\n\\[\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n\\]\n\n$$\nF = ma\n$$', ['x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', 'F = ma']],
  ['in a list and a table', '- **So** $E = mc^2$\n\n| Name | Formula |\n| --- | --- |\n| Elastic | $|E_d| > 1$ |', ['E = mc^2', '|E_d| > 1']],
])('a card draws formulas %s', async (_, markdown, drawn) => {
  await showNote(markdown);

  expect(formulas()).toEqual(drawn);
  expect(screen.queryByText(/\$|\\/)).toBeNull();
});

test('a card keeps amounts of money, code and brackets a person typed as text', async () => {
  await showNote('It rose from $5 to $10, or (US$) 7, and `$a$` stays, \\[as typed\\] and \\(here\\).');

  expect(screen.getByText('It rose from $5 to $10, or (US$) 7, and $a$ stays, [as typed] and (here).')).toBeVisible();
  expect(formulas()).toEqual([]);
});

test('a card shows a formula that can’t be read as it was written', async () => {
  await showNote('Then $\\notacommand{x}$ follows.');

  expect(screen.getByText('Then \\notacommand{x} follows.')).toBeVisible();
  expect(formulas()).toEqual([]);
});

test('a formula in a sentence scrolls on a line of its own only where it is wider than the card', async () => {
  const long = Array.from({ length: 12 }, (_, i) => `x_{${i}}`).join(' + ');
  await showNote(`Short $y$ here.\n\nThe sum $${long}$ grows.`);

  const layout = { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 25 } } };
  await fireEvent(screen.getByText(/^Short/), 'layout', layout);
  await fireEvent(screen.getByText(/^The sum/), 'layout', layout);

  expect(scrollsSideways(screen.getByRole('img', { name: 'y' }))).toBe(false);
  expect(scrollsSideways(screen.getByRole('img', { name: long }))).toBe(true);
  expect(screen.getByText('grows.')).toBeVisible();
});

test('a flashcard draws the formulas in its question, hint and answer', async () => {
  await openCard({ flashcard: { front: 'What is $F$?', hint: 'It has $m$ in it', back: '$$F = ma$$' } }, 'flashcard');

  expect(formulas()).toEqual(['F', 'm']);

  await reveal();

  expect(formulas()).toEqual(['F', 'F = ma']);
});

test('at iOS’s largest text size, a formula grows as much as the words around it', async () => {
  const largest = 3.571;
  const formulaWidth = () => StyleSheet.flatten(screen.getByRole('img', { name: 'F' }).props.style).width;
  setTextSize(1);
  await openCard({ flashcard: { front: 'What is $F$?', back: 'Force' } }, 'flashcard');
  const width = formulaWidth();
  await cleanup();

  setTextSize(largest);
  await renderRouter('./src/app', { initialUrl: '/revision?note=n1&card=flashcard' });

  const grown = Math.min(largest, screen.getByText(/^What is/).props.maxFontSizeMultiplier || Infinity);
  expect(formulaWidth() / width).toBeCloseTo(grown);
});

test.each([1.3, 2])('on Android at %s times the size, a formula grows as much as the words around it, and its line as much as it needs', async (fontScale) => {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(36 as never);
  const formulaWidth = () => StyleSheet.flatten(screen.getByRole('img', { name: '\\frac{1}{2}' }).props.style).width;
  const words = () => StyleSheet.flatten(screen.getByText(/^Half is/).props.style);
  setTextSize(1);
  await showNote('- Half is $\\frac{1}{2}$ here.');
  const width = formulaWidth();
  const { fontSize, lineHeight } = words();
  await cleanup();

  setTextSize(fontScale);
  await renderRouter('./src/app', { initialUrl: '/revision?note=n1' });
  await reveal();

  const grown = androidGrown(fontSize) / fontSize;
  expect(formulaWidth() / width).toBeCloseTo(grown);
  expect(androidGrown(words().lineHeight)).toBeCloseTo(lineHeight * grown);
  expect(StyleSheet.flatten(screen.getByText('•').props.style).lineHeight).toBe(words().lineHeight);
});

test.each([
  ['on Android with larger text', 'android', 2],
  ['on iOS', 'ios', 1],
] as const)('%s, a list’s marker is as tall as its first line once a wide formula has left that line', async (_, os, fontScale) => {
  jest.replaceProperty(Platform, 'OS', os);
  if (os === 'android') jest.spyOn(Platform, 'Version', 'get').mockReturnValue(36 as never);
  const lineHeight = (text: string | RegExp) => StyleSheet.flatten(screen.getByText(text).props.style).lineHeight;
  const wide = Array.from({ length: 12 }, (_, i) => `\\frac{x_{${i}}}{2}`).join(' + ');
  setTextSize(fontScale);
  await showNote(`- The sum $${wide}$ grows.`);
  expect(lineHeight('•')).toBe(lineHeight(/^The sum/));

  await fireEvent(screen.getByText(/^The sum/), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 25 } } });

  expect(scrollsSideways(screen.getByRole('img', { name: wide }))).toBe(true);
  expect(lineHeight('•')).toBe(lineHeight(/^The sum/));
});

test('a cloze keeps its blanks in a list, a table and formatting, and shows a formula as an answer', async () => {
  await openCard({ cloze: { text: '**Force** is {{$ma$}}.\n\n- In {{newtons}}\n\n| Unit | Of |\n| --- | --- |\n| J | **{{work}}** |' } }, 'cloze');

  expect(screen.getAllByLabelText(/^Blank \d$/).map((blank) => blank.props.accessibilityLabel)).toEqual(['Blank 1', 'Blank 2', 'Blank 3']);
  expect(screen.getByText('•')).toBeVisible();
  expect(texts('columnheader')).toEqual(['Unit', 'Of']);
  expect(formulas()).toEqual([]);

  await reveal();

  expect(formulas()).toEqual(['ma']);
  expect(screen.getByText('newtons')).toBeVisible();
  expect(screen.getByText('work')).toBeVisible();
  expect(screen.queryByLabelText(/^Blank/)).toBeNull();
});

test('a cloze blanks a formula with braces in it, and answers with the formula', async () => {
  await openCard({ cloze: { text: 'Half is {{$\\frac{1}{2}$}} and energy is {{$m c^{2}$}}.' } }, 'cloze');

  expect(screen.getAllByLabelText(/^Blank \d$/)).toHaveLength(2);
  expect(formulas()).toEqual([]);

  await reveal();

  expect(formulas()).toEqual(['\\frac{1}{2}', 'm c^{2}']);
  expect(screen.queryByText(/[{}]{2}/)).toBeNull();
});

test('a cloze with a blank inside a formula shows as written, keeping the blank', async () => {
  await openCard({ cloze: { text: 'So $F = {{ma}}$ and [[n2|Newton]].' } }, 'cloze');

  expect(screen.getByLabelText('Blank 1')).toBeVisible();
  expect(screen.getByText(/^So \$F = /)).toHaveTextContent(/\$ and Newton\.$/);
});

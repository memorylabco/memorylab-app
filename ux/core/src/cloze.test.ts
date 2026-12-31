import { expect, test } from 'vitest';

import { clozeAnswers, clozeParts, fillBlanks } from './index';

test.each([
  ['a word', 'The {{matrix}} holds it', ['matrix']],
  ['two blanks', '{{O}} is oxygen, {{ H }} hydrogen', ['O', 'H']],
  ['a fraction', 'Half is {{$\\frac{1}{2}$}}.', ['$\\frac{1}{2}$']],
  ['a power', 'Energy is {{$m c^{2}$}}', ['$m c^{2}$']],
  ['a formula with several', '{{$x = \\frac{-b}{2a}$}} when it is zero', ['$x = \\frac{-b}{2a}$']],
  ['a formula with none', '{{$ma$}}', ['$ma$']],
  ['braces ending it', '{{x^{2}}} grows', ['x^{2}']],
  ['braces inside braces', '{{$\\sqrt{\\frac{a}{b_{1}}}$}}', ['$\\sqrt{\\frac{a}{b_{1}}}$']],
  ['braces written as text', '{{$\\{1, 2\\}$}} is a set', ['$\\{1, 2\\}$']],
  ['formulas on both sides of a word', '{{$x^{2}$}} and {{two}} and {{$y_{1}$}}', ['$x^{2}$', 'two', '$y_{1}$']],
  ['one brace never closed', '{{a{b}} and {{c}}', ['a{b', 'c']],
  ['one brace never opened', '{{x}}} and {{y}}', ['x', 'y']],
  ['the web extension’s cards', '{{c1::Spreading}} beats it', ['c1::Spreading']],
])('a blank holds %s', (_what, text, answers) => {
  expect(clozeAnswers(text)).toEqual(answers);
});

test.each([
  ['no braces', 'The matrix'],
  ['single braces', 'The {matrix}'],
  ['nothing inside', 'The {{}}'],
  ['braces never closed', 'The {{matrix'],
  ['a formula’s own braces', '$e^{{x}_{y}}$'],
])('there is no blank in text with %s', (_what, text) => {
  expect(clozeAnswers(text)).toEqual([]);
  expect(clozeParts(text)).toEqual([{ text }]);
});

test('a cloze’s parts are its text and its blanks in order, numbered from 1', () => {
  expect(clozeParts('Half is {{$\\frac{1}{2}$}} of {{one}}.')).toEqual([
    { text: 'Half is ' },
    { answer: '$\\frac{1}{2}$', blank: 1 },
    { text: ' of ' },
    { answer: 'one', blank: 2 },
    { text: '.' },
  ]);
});

test('filling a cloze’s blanks leaves none of their braces', () => {
  expect(fillBlanks('Half is {{$\\frac{1}{2}$}} of {{one}}.', (answer) => `<${answer}>`)).toBe('Half is <$\\frac{1}{2}$> of <one>.');
});

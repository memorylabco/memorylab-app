import { expect, it } from 'vitest';

import { sentence } from './sentence';

it.each([
  ['the enzymes sit in the matrix.', 'The enzymes sit in the matrix.'],
  ['this fact describes the Golgi apparatus', 'This fact describes the Golgi apparatus'],
  ['a muscle cell needs more ATP.', 'A muscle cell needs more ATP.'],
  ['The answer: right: its enzymes sit in the matrix.', 'Its enzymes sit in the matrix.'],
  ['it’s the site of the reaction.', 'It’s the site of the reaction.'],
])('starts the sentence “%s” with a capital, without its label', (written, shown) => {
  expect(sentence(written)).toBe(shown);
});

it.each([
  'mg is a milligram.',
  'mmol counts particles by the thousandth of a mole.',
  'mRNA carries the message to the ribosome.',
  'pH falls as the acid is added.',
  'x is the unknown in the equation.',
  'a is the first term of the sequence.',
  'sin x is the ratio of two sides.',
  'p53 stops a damaged cell dividing.',
  'mm',
  'malloc and free',
  'right:',
])('leaves “%s” as written, since a capital could change what it says', (written) => {
  expect(sentence(written)).toBe(written);
});

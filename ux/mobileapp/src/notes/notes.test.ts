import { matches, snippet } from './notes';

const highlighted = (text: string, query: string) =>
  matches(text, query)
    .filter((part) => part.match)
    .map((part) => part.text);

test('highlights every match, ignoring case', () => {
  expect(highlighted('Mitosis makes two cells; MITOSIS is quick', 'mitosis')).toEqual(['Mitosis', 'MITOSIS']);
});

test('highlights the matched text after a letter that grows when lowercased', () => {
  expect(highlighted('İstanbul', 'stan')).toEqual(['stan']);
});

test('highlights a word ending in a final sigma, which lowercases by its place in the word', () => {
  expect(highlighted('ΟΔΟΣ ΟΔΟΣ', 'ΟΔΟΣ')).toEqual(['ΟΔΟΣ', 'ΟΔΟΣ']);
});

test('starts a long snippet shortly before the match, after letters that grow when lowercased', () => {
  const text = `${'İ'.repeat(60)} lead words before the match here`;

  expect(snippet(text, 'match')).toBe('…lead words before the match here');
});

test('highlights each word where the text does not hold them together', () => {
  expect(highlighted('Working memory', 'memory working')).toEqual(['Working', 'memory']);
  expect(highlighted('Working memory', 'working memory')).toEqual(['Working memory']);
});

test('highlights words that overlap as one', () => {
  expect(highlighted('Mitochondria', 'chondria mitoch')).toEqual(['Mitochondria']);
});

test('highlights either apostrophe by the other', () => {
  expect(highlighted("The cell's wall", 'cell’s')).toEqual(["cell's"]);
});

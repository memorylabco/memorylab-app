import { plainText } from './plainText';

test('drops headings, list markers and quotes, keeping one line per block', () => {
  expect(plainText('# Cells\n\n> Quoted\n\n- one\n* two\n1. three\n- [x] done')).toBe(
    'Cells\nQuoted\none\ntwo\nthree\ndone',
  );
});

test('keeps the text of links and note links', () => {
  expect(plainText('See [the docs](https://example.com), [[n1|Mitosis]] and [[Meiosis]].')).toBe(
    'See the docs, Mitosis and Meiosis.',
  );
});

test('drops emphasis, code and strikethrough but keeps underscores inside words', () => {
  expect(plainText('**bold** _italic_ *also* `code` ~~gone~~ snake_case_name')).toBe(
    'bold italic also code gone snake_case_name',
  );
});

test('drops every mark the web editor writes', () => {
  expect(plainText('**bold**, *italic*, ~~struck~~, ++underlined++ and ***bold italic***')).toBe(
    'bold, italic, struck, underlined and bold italic',
  );
});

test('keeps text that only looks like markdown or HTML', () => {
  expect(plainText('2 * 3 = 6, snake_case_name, 50% off, a # b, [not a link], 1) one')).toBe(
    '2 * 3 = 6, snake_case_name, 50% off, a # b, [not a link], 1) one',
  );
  expect(plainText('Use <br> for a break, and x < y.')).toBe('Use <br> for a break, and x < y.');
});

test('keeps code as written, dropping only its fences and backticks', () => {
  expect(plainText('Run `a *b* c` now.\n\n```ts\nif (a < b && c > d) {\n  review_all();\n}\n```')).toBe(
    'Run a *b* c now.\nif (a < b && c > d) {\n  review_all();\n}',
  );
});

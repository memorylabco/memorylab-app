import { describe, expect, it, test } from 'vitest';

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

describe('what the editor escapes', () => {
  it.each([
    ['\\- bullet\\_b with snake\\_case', '- bullet_b with snake_case'],
    ['\\# x is a hash', '# x is a hash'],
    ['4 \\= 24', '4 = 24'],
    ['\\<b>tags\\</b>', '<b>tags</b>'],
    ['1\\. not a list', '1. not a list'],
    ['2 \\\\\\* 3, a \\\\ alone', '2 \\* 3, a \\ alone'],
    ['\\!\\"\\#\\$\\%\\&\\\'\\(\\)\\*\\+\\,\\-\\.\\/\\:\\;\\<\\=\\>\\?\\@\\[\\\\\\]\\^\\_\\`\\{\\|\\}\\~', '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'],
    ['\\*\\*not bold\\*\\*, \\[\\[not a link\\]\\] and \\`not code\\`', '**not bold**, [[not a link]] and `not code`'],
  ])('%s reads as it was typed', (markdown, text) => {
    expect(plainText(markdown)).toBe(text);
  });

  it('keeps a backslash that escapes nothing', () => {
    expect(plainText('C:\\Users\\me')).toBe('C:\\Users\\me');
  });
});

describe('emphasis', () => {
  it.each([
    ['form of *ir* plus *a* plus an infinitive. *Voy a estudiar*', 'form of ir plus a plus an infinitive. Voy a estudiar'],
    ['*a* and _b_ and **c** and ~~d~~ and ++e++', 'a and b and c and d and e'],
    ['**bold with *italic* inside** and *italic with **bold** inside*', 'bold with italic inside and italic with bold inside'],
    ['**[a *b* c](https://example.com)**', 'a b c'],
    ['**two lines\nof one paragraph**', 'two lines of one paragraph'],
    ['[[n1|**bold** name]]', 'bold name'],
    ['[[n1||x| of a set]] and [[|n1]]', '|x| of a set and [[|n1]]'],
    ['C\\+\\+ is ++not++ C', 'C++ is not C'],
    ['~~[[n1|Topic A]]~~s and ~~(gone)~~s', 'Topic As and (gone)s'],
    ['a*b, 5 * 3 * 2 and * alone', 'a*b, 5 * 3 * 2 and * alone'],
  ])('%s loses its marks', (markdown, text) => {
    expect(plainText(markdown)).toBe(text);
  });
});

describe('links', () => {
  it.each([
    ['[wiki](https://example.com/a_(b)) then *x*', 'wiki then x'],
    ['[titled](https://example.com "A title")', 'titled'],
    ['<https://example.com/a_b_c>', 'https://example.com/a_b_c'],
    ['https://example.com/_next_/a and _x_', 'https://example.com/_next_/a and x'],
    ['![A *cell*](cell.png)', 'A cell'],
    ['See [the source][1], [Oxygen][] and [Oxygen].\n\n[1]: https://a.example\n\n[oxygen]: https://b.example', 'See the source, Oxygen and Oxygen.\n[1]: https://a.example\n[oxygen]: https://b.example'],
    ['[a][2] and [b]', '[a][2] and [b]'],
    ['A claim.[^1]\n\n[^1]: The source, page 4.', 'A claim.[^1]\n[^1]: The source, page 4.'],
  ])('%s keeps only what shows', (markdown, text) => {
    expect(plainText(markdown)).toBe(text);
  });
});

it('shows a note link by its name, however long', () => {
  expect(plainText(`[[n1|${'x'.repeat(5000)}]]`)).toBe('x'.repeat(5000));
});

describe('blocks', () => {
  it.each([
    ['a quote in a quote, and a list in one', '> > deep\n>\n> - item', 'deep\nitem'],
    ['a line broken by hand', 'one  \ntwo\\\nthree', 'one\ntwo\nthree'],
    ['a heading with closing or underlining marks', '## Closed ##\n\nUnder\n===', 'Closed\nUnder'],
    ['code whose fence is longer than one inside it', '````md\n```js\nnested\n```\n````\nafter', '```js\nnested\n```\nafter'],
  ])('reads %s', (_, markdown, text) => {
    expect(plainText(markdown)).toBe(text);
  });
});

describe('markdown cut short', () => {
  const cut = (markdown: string) => plainText(markdown, { cut: true });

  it.each([
    ['See [[f7a3b2c1-4a5b', 'See'],
    ['See [[f7a3b2c1-4a5b-4c6d|Spanish Gra', 'See Spanish Gra'],
    ['See [[f7a3b2c1-4a5b-4c6d|Spanish Grammar]', 'See Spanish Grammar'],
    ['See [the guide](https://exam', 'See the guide'],
    ['Hello![[f7a3b2c1-4a5b-4c6d|Na', 'Hello!Na'],
    ['A **bold phra', 'A bold phra'],
    ['A **bold phrase*', 'A bold phrase'],
    ['An ~~old and **new', 'An old and new'],
    ['This is ++underlined+', 'This is underlined'],
    ['Escaped \\', 'Escaped'],
    ['An ++underlined wor', 'An underlined wor'],
    ['# A **bold head', 'A bold head'],
  ])('%s shows no mark and no note id', (markdown, text) => {
    expect(cut(markdown)).toBe(text);
  });

  it.each([
    ['2 * 3 = 6, snake_case and a - b'],
    ['Learn C++: then the rest'],
    ['It costs ~50 dollars, *see below, and [sic is not a link'],
    ['The ` mark and _private names'],
  ])('%s keeps marks that were not cut from anything', (markdown) => {
    expect(cut(markdown)).toBe(markdown);
  });
});

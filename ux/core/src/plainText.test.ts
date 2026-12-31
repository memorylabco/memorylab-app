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

describe('tables', () => {
  const wars = '| War | Years |\n| :--- | ---: |\n| First *Punic* | 264\u2013241 |\n| Second | 218 |';

  it.each([
    ['a table', wars, 'War Years\nFirst Punic 264\u2013241\nSecond 218'],
    ['a table between paragraphs', `Rome fought.\n\n${wars}\n\nCarthage lost.`, 'Rome fought.\nWar Years\nFirst Punic 264\u2013241\nSecond 218\nCarthage lost.'],
    ['a table right under text', `Rome fought.\n${wars}`, 'Rome fought.\nWar Years\nFirst Punic 264\u2013241\nSecond 218'],
    ['a table without outer bars', 'War | Years\n--- | ---\nFirst | 264', 'War Years\nFirst 264'],
    ['a table of one column', '| War |\n| --- |\n| First |', 'War\nFirst'],
    ['a table in a quote', '> | War | Years |\n> | --- | --- |\n> | First | 264 |', 'War Years\nFirst 264'],
    ['a table in a list item', '- Wars\n\n  | War | Years |\n  | --- | --- |\n  | First | 264 |', 'Wars\nWar Years\nFirst 264'],
    ['a table that starts a numbered item', '10. | War | Years |\n    | --- | --- |\n    | First | 264 |\n11. Peace', 'War Years\nFirst 264\nPeace'],
    ['empty cells', '|  | Years |\n| --- | --- |\n| First |  |', 'Years\nFirst'],
    ['a link to a note', '| War | Note |\n| --- | --- |\n| First | [[n2\\|Rome]] |', 'War Note\nFirst Rome'],
    ['a link to a note whose bar has no backslash', '| War | Note |\n| --- | --- |\n| First | [[n2|Rome]] |', 'War Note\nFirst Rome'],
    ['a bar in a cell', '| Or | And |\n| --- | --- |\n| a \\| b | c |', 'Or And\na | b c'],
    ['a formula with bars in a cell', '| Size | Of |\n| --- | --- |\n| $|x|$ | x |', 'Size Of\n|x| x'],
  ])('%s reads as its cells\u2019 text', (_what, markdown, text) => {
    expect(plainText(markdown)).toBe(text);
  });

  it.each([
    ['text with a bar in it', 'Read | write', 'Read | write'],
    ['bars over two lines', 'a | b\nc | d', 'a | b c | d'],
    ['a table in code', '```\n| a | b |\n| --- | --- |\n```', '| a | b |\n| --- | --- |'],
  ])('%s stays as it is', (_what, markdown, text) => {
    expect(plainText(markdown)).toBe(text);
  });
});

describe('formulas', () => {
  it.each([
    ['Inline $E = mc^2$ and $\\sqrt{x}$.', 'Inline E = mc^2 and \\sqrt{x}.'],
    ['With $a_1 * b_2 * c$ in *it*', 'With a_1 * b_2 * c in it'],
    ['$\\{1, 2\\}$ is a set', '\\{1, 2\\} is a set'],
    ['**So $x$** and [see $y$](https://example.com)', 'So x and see y'],
    ['In brackets \\(\\frac{1}{2}\\) too', 'In brackets \\frac{1}{2} too'],
    ['Then:\n\n$$\nx = 1\n+ y\n$$\n\nDone', 'Then:\nx = 1 + y\nDone'],
    ['Then $$a\n- b$$ here', 'Then a - b here'],
  ])('%s reads without what marks the formula', (markdown, text) => {
    expect(plainText(markdown)).toBe(text);
  });

  it.each([
    'It costs $5 to $10.',
    'US$5 and US$6',
    'Between $20 and more than $30 a year',
    'From $5, then $ 6 $',
    'A \u201c$HOME\u201d folder',
  ])('%s stays as it is', (text) => {
    expect(plainText(text)).toBe(text);
  });

  it('keeps dollar signs in code, and ones the editor escaped', () => {
    expect(plainText('`$a$` and \\$a\\$')).toBe('$a$ and $a$');
  });
});

describe('a table or a formula cut short', () => {
  it.each([
    ['in a link to a note', '| War | Note |\n| --- | --- |\n| First | [[n2\\|Krebs cyc', 'War Note\nFirst Krebs cyc'],
    ['in one whose bar has no backslash', '| War | Note |\n| --- | --- |\n| First | [[n2|Krebs cyc', 'War Note\nFirst Krebs cyc'],
    ['in the id of one', '| War | Note |\n| --- | --- |\n| First | [[dcde84b4-dc', 'War Note\nFirst'],
    ['in the row of dashes', '| War | Note |\n| --- | -', 'War Note'],
    ['in a formula', 'So $E = mc^', 'So E = mc^'],
    ['in a formula of its own', 'So:\n\n$$\n\\frac{1}', 'So:\n\\frac{1}'],
    ['after a price', 'It costs $5 or', 'It costs $5 or'],
  ])('%s', (_where, markdown, text) => {
    expect(plainText(markdown, { cut: true })).toBe(text);
  });
});

it.each(['\\|', '|'])('a table cut anywhere in or after a note\u2019s link written with %s never shows its id', (bar) => {
  const markdown = `| War | Note |\n| --- | --- |\n| First | [[f7a3b2c1-4a5b${bar}Rome]] |`;
  for (let end = markdown.indexOf('[[') + 3; end <= markdown.length; end += 1) {
    const text = plainText(markdown.slice(0, end), { cut: true });
    expect(text, markdown.slice(0, end)).toMatch(/^War Note\nFirst(?: R(?:o(?:m(?:e)?)?)?)?$/);
  }
});

test.each([
  ['prices', '- $5\n'],
  ['two dollar signs never closed', '- a $$ b\n'],
  ['brackets never closed', '- a \\( b\n'],
  ['bars over dashes', 'a | b - c\n'],
  ['tables', '| a |\n| --- |\n- x\n'],
])('a long list of %s is read as fast as its size allows', (_what, line) => {
  const started = performance.now();
  plainText(line.repeat(10_000));
  // Read again from each line, it would take minutes.
  expect(performance.now() - started).toBeLessThan(2000);
}, 20_000);

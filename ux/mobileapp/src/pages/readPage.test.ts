import { readPage } from './readPage';

const text = (value: string, ...marks: string[]) => ({ type: 'text', text: value, ...(marks.length && { marks: marks.map((type) => ({ type })) }) });
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const line = (value: string) => ({ kind: 'paragraph', runs: [{ text: value }] });

test('a page’s blocks and formatting are read from its document', () => {
  const page = doc(
    { type: 'heading', attrs: { level: 2 }, content: [text('Cell respiration')] },
    paragraph(text('Glucose is '), text('split', 'bold', 'italic'), text(' in the '), text('cytosol', 'underline'), text('.', 'strike')),
    paragraph(text('Run '), text('npm test', 'code'), { type: 'hardBreak' }, text('then rest')),
    { type: 'codeBlock', attrs: { language: null }, content: [text('a = 1\n  b = 2')] },
    { type: 'horizontalRule' },
  );

  expect(readPage(page)).toEqual([
    { kind: 'heading', level: 2, runs: [{ text: 'Cell respiration' }] },
    {
      kind: 'paragraph',
      runs: [
        { text: 'Glucose is ' },
        { text: 'split', bold: true, italic: true },
        { text: ' in the ' },
        { text: 'cytosol', underline: true },
        { text: '.', strike: true },
      ],
    },
    { kind: 'paragraph', runs: [{ text: 'Run ' }, { text: 'npm test', code: true }, { text: '\n' }, { text: 'then rest' }] },
    { kind: 'code', runs: [{ text: 'a = 1\n  b = 2' }] },
    { kind: 'rule' },
  ]);
});

test('lists keep their numbers and nesting, and a quote what is in it', () => {
  const item = (...content: unknown[]) => ({ type: 'listItem', content });
  const page = doc(
    {
      type: 'orderedList',
      attrs: { start: 3 },
      content: [item(paragraph(text('Third')), { type: 'bulletList', content: [item(paragraph(text('Under it')))] }), item(paragraph(text('Fourth')))],
    },
    { type: 'blockquote', content: [paragraph(text('One')), { type: 'bulletList', content: [item(paragraph(text('Two')))] }] },
  );

  expect(readPage(page)).toEqual([
    {
      kind: 'list',
      items: [
        { marker: '3.', blocks: [line('Third'), { kind: 'list', items: [{ marker: '◦', blocks: [line('Under it')] }] }] },
        { marker: '4.', blocks: [line('Fourth')] },
      ],
    },
    { kind: 'quote', blocks: [line('One'), { kind: 'list', items: [{ marker: '•', blocks: [line('Two')] }] }] },
  ]);
});

test('text a person typed that looks like markdown or HTML shows as it was typed', () => {
  expect(readPage(doc(paragraph(text('2 * 3 * 4 is <b>24</b>, $5 & [[this]]'))))).toEqual([line('2 * 3 * 4 is <b>24</b>, $5 & [[this]]')]);
});

test('a table pasted into a page is read as a table, and other markdown in a code block as code', () => {
  const code = (value: string) => ({ type: 'codeBlock', attrs: { language: 'markdown' }, content: [text(value)] });

  expect(readPage(doc(code('| War | Years |\n| --- | --- |\n| First | 23 |'), code('# Not a table')))).toEqual([
    {
      kind: 'table',
      header: [
        { runs: [{ text: 'War' }], align: 'left' },
        { runs: [{ text: 'Years' }], align: 'left' },
      ],
      rows: [[{ runs: [{ text: 'First' }], align: 'left' }, { runs: [{ text: '23' }], align: 'left' }]],
    },
    { kind: 'code', runs: [{ text: '# Not a table' }] },
  ]);
});

test('what the phone can’t draw is left out, and the text in and around it is kept', () => {
  const page = doc(
    paragraph(text('Before')),
    { type: 'image', attrs: { src: 'https://example.com/map.png' } },
    { type: 'callout', content: [text('Loose '), text('words', 'bold'), paragraph(text('A line in it'))] },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph(text('A cell'))] }] }] },
    paragraph({ type: 'mention', attrs: { id: 'x' } }, text('After', 'highlight')),
    null,
    { type: 'paragraph' },
    { content: 'broken' },
  );

  expect(readPage(page)).toEqual([
    line('Before'),
    { kind: 'paragraph', runs: [{ text: 'Loose ' }, { text: 'words', bold: true }] },
    line('A line in it'),
    line('A cell'),
    line('After'),
  ]);
});

test('a page stored as HTML reads as the web opens it', () => {
  const html = `<h1>Rome &amp; Carthage</h1>
    <p>Fought <strong>three <em>wars</em></strong> over a<br>century.&nbsp;See <a href="https://example.com/?a=1&b=2">Livy</a>.</p>
    <ol start="2"><li><p>Hannibal</p><ul><li>Alps</li><li>Cannae</li></ul></li></ol>
    <blockquote><p><u>Carthage</u> &#8220;must&#x201D; be <s>saved</s></p></blockquote>
    <pre><code class="language-js">if (a &lt; b) {
  go();
}</code></pre><hr><!-- a note --><p></p><p>1 &lt; 2 &copy; <code>&amp;lt;</code></p>`;

  expect(readPage(html)).toEqual([
    { kind: 'heading', level: 1, runs: [{ text: 'Rome & Carthage' }] },
    {
      kind: 'paragraph',
      runs: [
        { text: 'Fought ' },
        { text: 'three ', bold: true },
        { text: 'wars', bold: true, italic: true },
        { text: ' over a' },
        { text: '\n' },
        { text: 'century.\u00a0See ' },
        { text: 'Livy' },
        { text: '.' },
      ],
    },
    {
      kind: 'list',
      items: [
        {
          marker: '2.',
          blocks: [line('Hannibal'), { kind: 'list', items: [{ marker: '◦', blocks: [line('Alps')] }, { marker: '◦', blocks: [line('Cannae')] }] }],
        },
      ],
    },
    {
      kind: 'quote',
      blocks: [{ kind: 'paragraph', runs: [{ text: 'Carthage', underline: true }, { text: ' “must” be ' }, { text: 'saved', strike: true }] }],
    },
    { kind: 'code', runs: [{ text: 'if (a < b) {\n  go();\n}' }] },
    { kind: 'rule' },
    { kind: 'paragraph', runs: [{ text: '1 < 2 &copy; ' }, { text: '&lt;', code: true }] },
  ]);
});

test('HTML that leaves tags open, or holds none, still gives all its text', () => {
  expect(readPage('<p>One<p>Two <b>bold</b><ul><li>A<li>B</ul></section>Loose <img src="a>b.png"> end')).toEqual([
    line('One'),
    { kind: 'paragraph', runs: [{ text: 'Two ' }, { text: 'bold', bold: true }] },
    { kind: 'list', items: [{ marker: '•', blocks: [line('A')] }, { marker: '•', blocks: [line('B')] }] },
    { kind: 'paragraph', runs: [{ text: 'Loose ' }, { text: ' end' }] },
  ]);
  expect(readPage('Just text, where 1 < 2')).toEqual([line('Just text, where 1 < 2')]);
});

test.each([undefined, null, '', { type: 'doc' }, 7])('a page with no text, stored as %p, has no blocks', (content) => {
  expect(readPage(content)).toEqual([]);
});

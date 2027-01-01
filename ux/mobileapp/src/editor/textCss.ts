const texts = [
  { selector: 'body', size: 16, line: 26 },
  { selector: '.ProseMirror h1, .ProseMirror h2', size: 20, line: 28 },
  { selector: '.ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6', size: 17, line: 24 },
  { selector: '.ProseMirror pre', size: 14, line: 21 },
];

/** The sizes of a note's text, each grown by `grow`, with its lines as far apart for its size as before. */
export const textCss = (grow: (size: number) => number) =>
  texts
    .map(({ selector, size, line }) => `${selector} { font-size: ${grow(size)}px; line-height: ${(grow(size) * line) / size}px; }`)
    .join('\n');

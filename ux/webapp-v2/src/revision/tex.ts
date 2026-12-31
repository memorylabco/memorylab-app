import katex from 'katex';
import 'katex/dist/katex.min.css';

/** The formula as KaTeX draws it, with MathML for screen readers. Throws when it can't read the TeX. */
export const texHtml = (tex: string, display: boolean): string =>
  katex.renderToString(tex, { displayMode: display, throwOnError: true, strict: 'ignore', trust: false, maxSize: 20, maxExpand: 200 });

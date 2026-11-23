// Builds the note editor's WebView page into src/editor/editorHtml.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, '..');
const out = path.join(app, 'src/editor');

const [{ output }] = await build({
  configFile: false,
  root: here,
  logLevel: 'warn',
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  resolve: {
    alias: [
      // The published web entry bundles its own TipTap; its source uses the one installed here.
      {
        find: /^@10play\/tentap-editor$/,
        replacement: path.join(app, 'node_modules/@10play/tentap-editor/src/webEditorUtils/index.ts'),
      },
    ],
    // The web apps' React 18 sits at the repository root, where @tiptap/react would find it.
    dedupe: ['react', 'react-dom'],
  },
  build: {
    write: false,
    target: 'es2015',
    minify: true,
    lib: { entry: path.join(here, 'index.tsx'), formats: ['iife'], name: 'noteEditor', fileName: () => 'editor.js' },
  },
});

const script = output.find((file) => file.type === 'chunk').code.replaceAll('</script', '<\\/script');
const page = fs
  .readFileSync(path.join(here, 'index.html'), 'utf8')
  .replace('<!--NOTE_EDITOR_SCRIPT-->', () => `<script>${script}</script>`);

fs.writeFileSync(path.join(out, 'editorHtml.js'), `export const editorHtml = ${JSON.stringify(page)};\n`);
fs.writeFileSync(path.join(out, 'editorHtml.d.ts'), 'export declare const editorHtml: string;\n');
console.log(`Built the note editor page: ${Math.round(page.length / 1024)} KB`);

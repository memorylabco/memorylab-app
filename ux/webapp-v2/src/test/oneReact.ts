import { createRequire, registerHooks } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// npm hoists Base UI and its helpers to the repository root, where Node finds v1's React 18.
// Vite's dedupe covers the build; this does the same for the modules Node loads in tests.
const fromApp = createRequire(join(__dirname, '../../package.json'));
const shared = /^(react|react-dom)(\/.*)?$/;
let resolving = false;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (resolving || !shared.test(specifier)) return nextResolve(specifier, context);
    resolving = true;
    try {
      return { url: pathToFileURL(fromApp.resolve(specifier)).href, format: 'commonjs', shortCircuit: true };
    } finally {
      resolving = false;
    }
  },
});

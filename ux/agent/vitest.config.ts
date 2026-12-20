import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // LangGraph's interrupt() finds its run through AsyncLocalStorage, which neither a browser nor the phone has.
  resolve: { alias: { 'node:async_hooks': fileURLToPath(new URL('./src/asyncLocalStorageShim.ts', import.meta.url)) } },
  // So the tests run LangChain on the stand-in for AsyncLocalStorage too.
  test: { server: { deps: { inline: [/@langchain\//] } } },
});

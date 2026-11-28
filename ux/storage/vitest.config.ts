import { configDefaults, defineConfig } from 'vitest/config';

// The sync API tests need the sync test host; vitest.api.config.ts runs them.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, '**/*.api.test.ts'] },
});

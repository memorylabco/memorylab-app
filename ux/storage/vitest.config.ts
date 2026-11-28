import { configDefaults, defineConfig } from 'vitest/config';

// A zone ahead of UTC, with daylight saving, so a local day and a UTC day differ near midnight on every machine.
process.env.TZ = 'Australia/Sydney';

// The sync API tests need the sync test host; vitest.api.config.ts runs them.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, '**/*.api.test.ts'] },
});

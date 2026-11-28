import { defineConfig } from 'vitest/config';

// A zone ahead of UTC, with daylight saving, so a local day and a UTC day differ near midnight on every machine.
process.env.TZ = 'Australia/Sydney';

export default defineConfig({});

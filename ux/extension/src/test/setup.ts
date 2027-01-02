import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { locks } from 'node:worker_threads';
import { afterEach, vi } from 'vitest';

/** Waits for the storage writes a test left under way, which would otherwise go on without Chrome. */
async function settle() {
  for (let busy = true; busy; ) {
    await new Promise((resolve) => setTimeout(resolve));
    const { held = [], pending = [] } = await locks.query();
    busy = held.length + pending.length > 0;
  }
}

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await settle();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

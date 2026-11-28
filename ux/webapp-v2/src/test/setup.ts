import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// A test reaches the network only through a fake of its own, such as the content API's.
beforeEach(() => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    throw new Error(`A test sent ${String(input)} without faking it`);
  });
});

afterEach(() => {
  cleanup();
});

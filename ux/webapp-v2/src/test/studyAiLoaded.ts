import { screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

/** Waits for the panel itself, which takes over from the box shown while its code is fetched. */
export async function studyAiLoaded() {
  await waitFor(() => expect(screen.getByRole('complementary', { name: 'Study AI' })).not.toHaveAttribute('aria-busy'), { timeout: 15_000 });
}

import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { StudyAiBoundary } from './StudyAiBoundary';

afterEach(() => vi.unstubAllGlobals());

function Unfetched(): never {
  throw new TypeError('Failed to fetch dynamically imported module');
}

const openPanel = () =>
  render(
    <StudyAiBoundary onFail={() => {}} onClose={() => {}}>
      <Unfetched />
    </StudyAiBoundary>,
  );

it('says Study AI couldn’t load before a connection that never answers lets it say why', () => {
  vi.stubGlobal('fetch', () => new Promise(() => {}));

  openPanel();

  expect(screen.getByRole('alert')).toHaveTextContent(/^Study AI couldn’t load\.$/);
});

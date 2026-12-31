import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { StorageProvider } from '../storage/StorageProvider';
import { testStorage } from '../test/testStorage';
import { OutOfDate } from './OutOfDate';

afterEach(() => vi.unstubAllGlobals());

/** A page whose storage worker couldn't be fetched, at an address that serves the release given. */
async function typedWithoutStorage(script: string) {
  document.head.innerHTML = '<script type="module" src="/assets/index-one.js"></script>';
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  vi.stubGlobal('fetch', async () => {
    await answered;
    return new Response(`<script type="module" src="${script}"></script>`);
  });
  const { storage } = testStorage();
  const state = { ...storage.state(), unfetched: true };
  render(
    <StorageProvider storage={{ ...storage, state: () => state }}>
      <OutOfDate>
        <input aria-label="Deck name" />
      </OutOfDate>
    </StorageProvider>,
  );
  await userEvent.type(screen.getByRole('textbox', { name: 'Deck name' }), 'Latin');
  answer();
  // jsdom hides a popover, having no top layer to show it in.
  return screen.findByRole('alert', { hidden: true });
}

it('doesn’t blame an update when the storage worker is missed and the release is the same', async () => {
  const notice = await typedWithoutStorage('/assets/index-one.js');

  expect(notice).toHaveTextContent('Memory Lab couldn’t open your notes');
  expect(notice).toHaveTextContent('typed outside a note or page');
  expect(screen.getByRole('textbox', { name: 'Deck name' })).toHaveValue('Latin');
});

it('says Memory Lab was updated when another release has taken the storage worker away', async () => {
  const notice = await typedWithoutStorage('/assets/index-two.js');

  expect(notice).toHaveTextContent('Memory Lab was updated');
  expect(notice).toHaveTextContent('typed outside a note or page');
});

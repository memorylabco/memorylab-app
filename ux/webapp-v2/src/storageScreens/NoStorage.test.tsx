import { screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, findApp, openApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';

const warning = 'This browser isn’t keeping your notes, so Memory Lab may not work properly.';
const advice = 'Use Chrome, Edge, Safari or Firefox in a normal window, not a private one, with site data allowed for memorylab.co.';

const signedIn = () => new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });

// Each screen, and what shows once it has opened.
const screens = [
  { path: '/', opened: findApp },
  { path: '/notes', opened: findApp },
  { path: '/settings', opened: () => screen.findByRole('dialog', { name: 'Settings' }) },
  { path: '/revision/session', opened: () => screen.findByRole('main') },
];

afterEach(() => {
  closeApps();
});

describe('a browser that keeps no lasting storage', () => {
  for (const { path, opened } of screens) {
    test(`shows the banner over ${path}, and opens it without waiting for a first sync`, async () => {
      openApp(path, signedIn(), testStorage({ firstSyncFinished: false, lasting: false }).storage);

      await opened();
      expect(await screen.findByText(warning)).toBeInTheDocument();
      expect(screen.getByText(advice)).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Getting your notes' })).not.toBeInTheDocument();
    });
  }

  test('shows the banner on the sign-in screen', async () => {
    openApp('/login', new FakeFirebase(), testStorage({ lasting: false }).storage);

    await screen.findByRole('button', { name: /Google/ });
    expect(await screen.findByText(warning)).toBeInTheDocument();
  });
});

describe('a browser that keeps lasting storage', () => {
  for (const persisted of [true, false]) {
    for (const { path, opened } of screens) {
      test(`shows no banner over ${path}, ${persisted ? 'agreeing' : 'declining'} to keep it when space runs low`, async () => {
        openApp(path, signedIn(), testStorage({ persisted }).storage);

        await opened();
        expect(screen.queryByText(warning)).not.toBeInTheDocument();
      });
    }
  }

  test('shows no banner on the sign-in screen', async () => {
    openApp('/login', new FakeFirebase(), testStorage().storage);

    await screen.findByRole('button', { name: /Google/ });
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
  });
});

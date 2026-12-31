import { streamReply } from '@memorylab/agent/test/fakeAiEndpoint';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { typedText } from '../update/typedText';
import { ai, openApp, openStudyAi, panel, STREAM } from './test/studyAiApp';

let session: typeof import('./session');

beforeAll(async () => {
  [session] = await Promise.all([import('./session'), import('./StudyAiPanel')]);
}, 60_000);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.doUnmock('./session');
  vi.unstubAllGlobals();
});

/** Holds Study AI's real agent back, as on a slow connection, until it is let `arrive` or `fail`. */
function slowAgent() {
  let arrive!: () => void;
  let fail!: () => void;
  const arrival = new Promise<void>((resolve, reject) => {
    arrive = resolve;
    fail = () => reject(new TypeError('Failed to fetch dynamically imported module'));
  });
  arrival.catch(() => {});
  vi.doMock('./session', async () => {
    await arrival;
    return session;
  });
  return { arrive, fail };
}

const log = () => within(panel()).getByRole('log', { name: 'Conversation' });

it('counts a question asked before Study AI has loaded as text a reload would lose, until it is answered', async () => {
  const agent = slowAgent();
  openApp('/');
  const user = userEvent.setup();
  await openStudyAi(user);
  await user.keyboard('Why cristae?{Enter}');
  expect(log()).toHaveTextContent('Why cristae?');
  expect(typedText()).toBe('lost');

  ai.reply(STREAM, streamReply({ content: 'More room.' }));
  agent.arrive();

  expect(await within(panel()).findByText('More room.')).toBeInTheDocument();
  await waitFor(() => expect(typedText()).toBe('kept'));
});

it('keeps a question on screen, as text a reload would lose, when Study AI cannot load', async () => {
  const agent = slowAgent();
  openApp('/');
  const user = userEvent.setup();
  await openStudyAi(user);
  await user.keyboard('Why cristae?{Enter}');

  agent.fail();

  expect(await within(panel()).findByRole('alert')).toHaveTextContent('Study AI couldn’t load.');
  expect(log()).toHaveTextContent('Why cristae?');
  expect(typedText()).toBe('lost');
});

it('shows a question from the search while Study AI loads, as text a reload would lose', async () => {
  const agent = slowAgent();
  openApp('/');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /^Search/ }));
  await user.keyboard('cristae');
  await user.click(within(screen.getByRole('dialog', { name: 'Search' })).getByRole('option', { name: /^Ask Study AI about/ }));

  await waitFor(() => expect(log()).toHaveTextContent('cristae'));
  expect(typedText()).toBe('lost');

  ai.reply(STREAM, streamReply({ content: 'Folds.' }));
  agent.arrive();
  expect(await within(panel()).findByText('Folds.')).toBeInTheDocument();
  expect(within(log()).getAllByText('cristae')).toHaveLength(1);
});

it('keeps a key pressed at the moment Study AI finishes loading', async () => {
  const agent = slowAgent();
  openApp('/');
  const user = userEvent.setup();
  await openStudyAi(user);
  const box = within(panel()).getByRole<HTMLTextAreaElement>('textbox', { name: 'Ask Study AI' });
  // Safari can render between putting a letter in the box and telling the page.
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'W');

  await act(async () => {
    agent.arrive();
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  fireEvent.input(box);
  await user.type(box, 'hy?');

  expect(box).toHaveValue('Why?');
  ai.reply(STREAM, streamReply({ content: 'More room.' }));
  await user.keyboard('{Enter}');
  expect(await within(panel()).findByText('More room.')).toBeInTheDocument();
  expect(log()).toHaveTextContent('Why?');
  expect(box).toHaveValue('');
});

it.each([
  ['typed once Study AI could not load', '', 'Why cristae?', 'Why cristae?'],
  ['sent before Study AI could not load, and what was typed since', 'Why cristae?{Enter}', 'And then?', 'Why cristae?\n\nAnd then?'],
])('has what was %s in the box when it is closed and opened again', async (_what, before, after, kept) => {
  const agent = slowAgent();
  openApp('/');
  const user = userEvent.setup();
  await openStudyAi(user);
  if (before) await user.keyboard(before);
  await act(async () => agent.fail());
  expect(await within(panel()).findByRole('alert')).toHaveTextContent('Study AI couldn’t load.');
  await user.keyboard(after);

  await user.click(within(panel()).getByRole('button', { name: 'Close Study AI' }));
  expect(typedText()).toBe('lost');
  await openStudyAi(user);

  expect(within(panel()).getByRole('textbox', { name: 'Ask Study AI' })).toHaveValue(kept);
});

it('has a question still waiting for Study AI to load in the box when it is closed and opened again', async () => {
  slowAgent();
  openApp('/');
  const user = userEvent.setup();
  await openStudyAi(user);
  await user.keyboard('Why cristae?{Enter}');

  await user.click(within(panel()).getByRole('button', { name: 'Close Study AI' }));
  expect(typedText()).toBe('lost');
  await openStudyAi(user);

  expect(within(panel()).getByRole('textbox', { name: 'Ask Study AI' })).toHaveValue('Why cristae?');
});

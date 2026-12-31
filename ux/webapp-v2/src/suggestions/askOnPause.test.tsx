import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useAskOnPause, type Left } from './askOnPause';

const note = { title: 'Mitochondria', content: 'Mitochondria have two membranes and cristae.' };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A screen that has asked about the note, whose reply comes when the test says. */
async function asked() {
  const left: Left<string>[] = [];
  let reply!: { resolve: (answer: string) => void; reject: (error: Error) => void };
  const ask = () => new Promise<string>((resolve, reject) => (reply = { resolve, reject }));
  const screen = renderHook(() => useAskOnPause(true, note, () => note, ask, (handed) => left.push(handed)));
  await act(() => vi.advanceTimersByTimeAsync(3000));
  return { left, reply, ...screen };
}

const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
};

it('hands over a reply that came as the screen went, before the screen showed it', async () => {
  const { left, reply, result, unmount } = await asked();

  // React draws nothing until this ends, as when both come in one busy moment.
  await act(async () => {
    reply.resolve('Cell Biology');
    await settle();
    expect(result.current).toBeUndefined();
    unmount();
  });

  expect(left).toHaveLength(1);
  expect(left[0]!.note).toEqual(note);
  expect(await left[0]!.reply).toBe('Cell Biology');
});

it('hands over nothing of an ask that failed before the screen went', async () => {
  const { left, reply, unmount } = await asked();
  await act(async () => {
    reply.reject(new Error('502'));
    await settle();
  });

  unmount();

  expect(left).toEqual([]);
});

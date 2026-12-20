import { renderRouter, screen } from './router';
import { signedIn } from './signedIn';

beforeEach(signedIn);

afterEach(() => {
  jest.useRealTimers();
});

test.failing(
  'a test that runs past its time limit fails',
  async () => {
    await renderRouter('./src/app', { initialUrl: '/decks' });
    await screen.findByText('Not on any screen');
  },
  1,
);

test('the test after one that ran past its time limit renders its own screen', async () => {
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(screen.getByRole('header', { name: 'Decks' })).toBeVisible();
});

let thenCalls = 0;

test('a test that returns a thenable has it run once', () => {
  const thenable = {
    then(resolve: () => void) {
      thenCalls++;
      resolve();
    },
  };
  return thenable as unknown as Promise<void>;
});

test('the thenable before ran once', () => {
  expect(thenCalls).toBe(1);
});

test('a generator test runs to its end', function* (): Generator<Promise<string>, void, string> {
  expect(yield Promise.resolve('resolved')).toBe('resolved');
} as unknown as jest.ProvidesCallback);

let lateBodyFinished = false;

test.concurrent.failing(
  'a concurrent test that runs past its time limit fails',
  async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    lateBodyFinished = true;
  },
  5,
);

test.concurrent('a concurrent test beside it passes', async () => {});

test('the test after a timed-out concurrent test starts once its body has finished', () => {
  expect(lateBodyFinished).toBe(true);
});

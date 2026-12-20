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

describe('a test that returns a thenable', () => {
  let thenCalls = 0;

  afterEach(() => {
    expect(thenCalls).toBe(1);
  });

  test('has it run once', () => {
    const thenable = {
      then(resolve: () => void) {
        thenCalls++;
        resolve();
      },
    };
    return thenable as unknown as Promise<void>;
  });
});

test('a generator test runs to its end', function* (): Generator<Promise<string>, void, string> {
  expect(yield Promise.resolve('resolved')).toBe('resolved');
} as unknown as jest.ProvidesCallback);

describe('a concurrent test that runs past its time limit', () => {
  let finished: boolean | undefined;

  // Jest runs no afterEach for a concurrent test.
  afterAll(() => {
    if (finished !== undefined) expect(finished).toBe(true);
  });

  test.concurrent.failing(
    'fails, and its body finishes before the tests after it start',
    async () => {
      finished = false;
      await new Promise((resolve) => setTimeout(resolve, 100));
      finished = true;
    },
    5,
  );

  test.concurrent('leaves a concurrent test beside it to pass', async () => {});
});

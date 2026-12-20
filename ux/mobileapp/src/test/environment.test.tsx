import { renderRouter, screen } from './router';
import { signedIn } from './signedIn';

beforeEach(signedIn);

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

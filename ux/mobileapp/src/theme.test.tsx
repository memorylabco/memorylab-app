import { useColorScheme } from 'react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { signedIn } from './test/signedIn';

beforeEach(signedIn);

const schemes = [
  { scheme: 'light', ink: '#1C1A17', plus: '#1C1A17' },
  { scheme: 'dark', ink: '#F3EFEA', plus: '#FBA73B' },
] as const;

test.each(schemes)(
  'in $scheme mode the text and the + button take the $scheme colours',
  async ({ scheme, ink, plus }) => {
    jest.mocked(useColorScheme).mockReturnValue(scheme);
    await renderRouter('./src/app');

    expect(screen.getByRole('header', { name: 'Memory Lab' })).toHaveStyle({ color: ink });
    expect(screen.getByRole('button', { name: 'New note' })).toHaveStyle({
      backgroundColor: plus,
    });
  },
);

test('headings use Plus Jakarta Sans and body text Open Sans', async () => {
  await renderRouter('./src/app', { initialUrl: '/decks' });

  expect(screen.getByRole('header', { name: 'Decks' })).toHaveStyle({
    fontFamily: 'PlusJakartaSans_800ExtraBold',
  });
  expect(screen.getByText('Your decks will show here.')).toHaveStyle({
    fontFamily: 'OpenSans_400Regular',
  });
});

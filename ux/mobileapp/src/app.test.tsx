import { renderRouter, screen } from 'expo-router/testing-library';

test('the app opens on a home screen titled Memory Lab', async () => {
  await renderRouter('./src/app');

  expect(screen).toHavePathname('/');
  expect(screen.getByRole('header', { name: 'Memory Lab' })).toBeVisible();
});

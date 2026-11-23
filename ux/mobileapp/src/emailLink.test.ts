import { redirectSystemPath } from './app/+native-intent';

const actionLink =
  'https://memorylab.firebaseapp.com/__/auth/action?apiKey=key&mode=signIn&oobCode=oob%2B1&continueUrl=https%3A%2F%2Flinks.test%2Fsign-in&lang=en';

test.each([
  ['the action link itself', actionLink],
  ['a hosting link that wraps the action link', `https://links.test/__/auth/links?link=${encodeURIComponent(actionLink)}`],
  ['the continue URL with the action parameters', 'https://links.test/sign-in?apiKey=key&mode=signIn&oobCode=oob%2B1'],
])('an email sign-in link opens the email link screen: %s', (_, url) => {
  expect(redirectSystemPath({ path: url, initial: true })).toBe('/email-link?oobCode=oob%2B1');
});

test('any other link opens where it points', () => {
  const link = 'memorylab://decks?mode=resetPassword&oobCode=x';

  expect(redirectSystemPath({ path: link, initial: false })).toBe(link);
});

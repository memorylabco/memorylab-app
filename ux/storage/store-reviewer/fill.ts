import { fillAccount } from './fillAccount';
import { fullLibrary, spareLibrary } from './library';

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

async function main() {
  const unknown = process.argv.slice(2).filter((argument) => argument !== '--spare');
  if (unknown.length > 0) throw new Error(`Unknown argument: ${unknown.join(' ')}. The only one is --spare`);
  const spare = process.argv.includes('--spare');

  const contentApiUrl = setting('EXPO_PUBLIC_CONTENT_API_URL');
  const email = setting('REVIEWER_EMAIL');
  console.log(`Filling ${email} on ${contentApiUrl} with ${spare ? 'a few notes' : 'the full library'}`);
  const { saved, notOurs, ...holds } = await fillAccount({
    contentApiUrl,
    firebaseAuthUrl: process.env.EXPO_PUBLIC_FIREBASE_AUTH_URL ?? 'https://identitytoolkit.googleapis.com/v1',
    firebaseApiKey: setting('EXPO_PUBLIC_FIREBASE_API_KEY'),
    storeReviewers: setting('EXPO_PUBLIC_STORE_REVIEWERS'),
    email,
    password: setting('REVIEWER_PASSWORD'),
    library: spare ? spareLibrary : fullLibrary,
  });
  console.log(`Saved ${saved} documents. The account now holds:`);
  console.table(holds);
  if (notOurs > 0) console.log(`${notOurs} notes, decks, topics or pages were added by whoever used the account, and were left alone.`);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});

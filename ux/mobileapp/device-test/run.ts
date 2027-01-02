// Opens a Release build of the app in the emulator running, signs in, and asks Study AI for a note:
// node device-test/run.ts <the APK build.sh made>
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { android } from './android.ts';
import { draft, fakeServices, linkCode, reply } from './fakeServices.ts';
import { apiKey, app, emailLinkUrl, port } from './settings.ts';

const [apk] = process.argv.slice(2);
if (!apk || !existsSync(apk)) {
  console.error(apk ? `There is no ${apk}. Build it with npm run test:device:build.` : 'Usage: node device-test/run.ts <the APK build.sh made>');
  process.exit(2);
}
const results = resolve(import.meta.dirname, 'results');
rmSync(results, { recursive: true, force: true });
mkdirSync(results, { recursive: true });

const services = fakeServices({ port, apiKey, emailLinkUrl });
const phone = android({ app, pictures: results });
const step = async (name: string, work: () => Promise<unknown>) => {
  console.log(`- ${name}`);
  await work();
  phone.picture(name.toLowerCase().replaceAll(/[^a-z]+/g, '-'));
};

// What is kept about a run mustn't hide why it failed.
function keep(work: () => void) {
  try {
    work();
  } catch (error) {
    console.error(`Couldn't keep it: ${error instanceof Error ? error.message : error}`);
  }
}

await services.start();
try {
  phone.install(apk);
  phone.forward(port);
  phone.open();

  await step('It opens', () => phone.see('Continue with email', 180));
  await step('An address is typed', async () => {
    await phone.tap('Continue with email');
    await phone.tap('Email address');
    await phone.keyboardOpen();
    phone.type('device-test@example.test');
    await phone.typed('Email address', 'device-test@example.test');
    await phone.clearOfKeyboard('Send sign-in link');
  });
  await step('The link is sent', async () => {
    await phone.tap('Send sign-in link');
    await phone.see('Check your email');
  });
  await step('The link signs in', async () => {
    // As Firebase sends it, wrapped in a link of the domain's that opens apps.
    const link = `${emailLinkUrl}?mode=signIn&oobCode=${linkCode}`;
    phone.openLink(`${new URL(emailLinkUrl).origin}/__/auth/links?link=${encodeURIComponent(link)}`);
    await phone.tap('Use AI', 120);
    await phone.tap('Skip setup');
    // The daily reminder is offered once on each phone.
    if ((await phone.tapFirst(['New note', 'Not now'])) === 'Not now') await phone.tap('New note');
    await phone.see('Message');
  });
  await step('A message is typed', async () => {
    await phone.tap('Message');
    await phone.keyboardOpen();
    phone.type('Add the word ubiquitous');
    await phone.typed('Message', 'Add the word ubiquitous');
    await phone.clearOfKeyboard('Send');
  });
  await step('Study AI answers', async () => {
    // The keyboard is still open, so one that covers Send takes this tap.
    await phone.tap('Send');
    await phone.see(reply);
    await phone.see(draft.title);
  });
  await step('The draft is saved', async () => {
    await phone.tap('Save');
    await phone.see('Undo');
    await phone.until('the note to reach the content API', () => services.notes().find((title) => title === draft.title));
  });
  if (services.refused.length) throw new Error(`The app sent requests the services refuse: ${services.refused.join(', ')}`);
  console.log('The app opened, signed in, and saved the note Study AI drafted.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
  keep(() => {
    if (!phone.running()) console.error('The app is no longer running.');
    phone.picture('failed');
  });
} finally {
  keep(() => writeFileSync(join(results, 'app.log'), phone.log()));
  keep(() => writeFileSync(join(results, 'windows.txt'), phone.windows()));
  services.stop();
}

// Bundles hermes/turn.ts to Hermes bytecode as the phone's build does, and runs it on the Hermes VM the phone's React
// Native ships. The VM comes from React Native's Maven artifact, which has a macOS build only.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { versions } from './versions.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const phone = resolve(here, '../../mobileapp');
const cache = join(here, '.cache');
const fromPhone = createRequire(join(phone, 'package.json'));

if (process.platform !== 'darwin') {
  console.error("The Hermes VM in React Native's Maven artifact runs on macOS only.");
  process.exit(2);
}
const recordedFor = JSON.stringify(JSON.parse(readFileSync(join(here, 'globals.json'), 'utf8')).versions);
if (recordedFor !== JSON.stringify(versions())) {
  console.error(`globals.json was recorded from an app with ${recordedFor}, and this one has ${JSON.stringify(versions())}. Record it again with record.mjs.`);
  process.exit(1);
}
mkdirSync(cache, { recursive: true });

const reactNative = dirname(fromPhone.resolve('react-native/package.json'));
const version = /HERMES_VERSION_NAME=(.+)/.exec(readFileSync(join(reactNative, 'sdks/hermes-engine/version.properties'), 'utf8'))[1].trim();
const vm = join(cache, `hermes-${version}`);
const framework = join(vm, 'destroot/Library/Frameworks/macosx');

if (!existsSync(framework)) {
  const tarball = `${vm}.tar.gz`;
  const url = `https://repo1.maven.org/maven2/com/facebook/hermes/hermes-ios/${version}/hermes-ios-${version}-hermes-ios-release.tar.gz`;
  console.log(`Downloading Hermes ${version}`);
  execFileSync('curl', ['-sfL', '-o', tarball, url], { stdio: 'inherit' });
  mkdirSync(vm, { recursive: true });
  execFileSync('tar', ['xzf', tarball, '-C', vm, 'destroot/include', 'destroot/Library/Frameworks/macosx'], { stdio: 'inherit' });
}

const host = join(vm, 'hermes-host');
const built = `${host}.cpp`;
if (!existsSync(host) || !existsSync(built) || readFileSync(join(here, 'host.cpp'), 'utf8') !== readFileSync(built, 'utf8')) {
  copyFileSync(join(here, 'host.cpp'), built);
  execFileSync(
    'clang++',
    ['-std=c++20', '-O1', `-I${join(vm, 'destroot/include')}`, `-F${framework}`, '-framework', 'hermesvm', `-Wl,-rpath,${framework}`, built, '-o', host],
    { stdio: 'inherit' },
  );
}

const bundle = join(cache, 'turn.hbc');
execFileSync(
  'npx',
  ['expo', 'export:embed', '--entry-file', join(here, 'turn.ts'), '--platform', 'ios', '--dev', 'false', '--minify', 'false', '--bytecode', '--bundle-output', bundle],
  { cwd: phone, stdio: 'inherit', env: { ...process.env, EXPO_OVERRIDE_METRO_CONFIG: join(here, 'metro.config.cjs') } },
);
try {
  execFileSync(host, [join(here, 'native.js'), bundle], { stdio: 'inherit' });
} catch (error) {
  process.exit(error.status ?? 1);
}

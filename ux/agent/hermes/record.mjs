// Records in globals.json the globals a phone gives the app, by running recordGlobals.ts in its Release build:
// node hermes/record.mjs <Release .app built for the simulator> <a booted simulator kept for this>
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { versions } from './versions.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const phone = resolve(here, '../../mobileapp');
const [build, device] = process.argv.slice(2);
if (!build || !device) {
  console.error('Usage: node hermes/record.mjs <Release .app built for the simulator> <a booted simulator kept for this>');
  process.exit(2);
}
const run = (command, args, options) => execFileSync(command, args, { stdio: 'inherit', ...options });

const posted = Promise.withResolvers();
const server = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  response.end();
  posted.resolve(JSON.parse(body));
});
await new Promise((listening) => server.listen(47620, '127.0.0.1', listening));

const app = join(here, '.cache/recorded.app');
rmSync(app, { recursive: true, force: true });
mkdirSync(dirname(app), { recursive: true });
cpSync(build, app, { recursive: true, verbatimSymlinks: true });
run(
  'npx',
  ['expo', 'export:embed', '--entry-file', join(here, 'recordGlobals.ts'), '--platform', 'ios', '--dev', 'false', '--minify', 'false', '--bytecode', '--bundle-output', join(app, 'main.jsbundle')],
  { cwd: phone },
);
run('codesign', ['--force', '--sign', '-', '--preserve-metadata=entitlements', app]);
run('xcrun', ['simctl', 'install', device, app]);
const plist = join(app, 'Info.plist');
const bundleId = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleIdentifier', plist], { encoding: 'utf8' }).trim();
run('xcrun', ['simctl', 'launch', '--terminate-running-process', device, bundleId]);

const timeout = setTimeout(() => posted.reject(new Error('The app sent nothing within two minutes.')), 120_000);
const globals = await posted.promise;
clearTimeout(timeout);
server.close();
run('xcrun', ['simctl', 'terminate', device, bundleId]);
rmSync(app, { recursive: true, force: true });
const lines = Object.entries(globals).map(([name, described]) => `    ${JSON.stringify(name)}: ${JSON.stringify(described)}`);
writeFileSync(join(here, 'globals.json'), `{\n  "versions": ${JSON.stringify(versions())},\n  "globals": {\n${lines.join(',\n')}\n  }\n}\n`);
console.log(`Recorded ${lines.length} globals.`);

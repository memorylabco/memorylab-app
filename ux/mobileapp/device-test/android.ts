import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

type Element = { label: string; text: string; x: number; y: number; bottom: number };

const adb = process.env.ANDROID_HOME ? join(process.env.ANDROID_HOME, 'platform-tools/adb') : 'adb';

// Installing the app as new deletes what it holds, so a real phone is never used, even when it is the only one attached.
function onlyEmulator() {
  const attached = execFileSync(adb, ['devices'], { encoding: 'utf8', timeout: 60_000 });
  const emulators = [...attached.matchAll(/^(emulator-\d+)\tdevice$/gm)].map(([, serial]) => serial);
  const wanted = process.env.ANDROID_SERIAL;
  const [serial] = wanted ? emulators.filter((emulator) => emulator === wanted) : emulators;
  if (!serial) throw new Error(wanted ? `${wanted} is not a running emulator.` : 'No emulator is running.');
  if (!wanted && emulators.length > 1) throw new Error(`Say which emulator to use in ANDROID_SERIAL: ${emulators.join(', ')}.`);
  return serial;
}

const unescape = (text: string) =>
  text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function screenOf(run: (args: string[]) => string): Element[] {
  let dump: string;
  try {
    dump = run(['exec-out', 'uiautomator', 'dump', '/dev/tty']);
  } catch {
    return [];
  }
  return [...dump.matchAll(/<node ([^>]*?)\/?>/g)].flatMap(([, attributes]) => {
    const read = (name: string) => unescape(new RegExp(`(?:^| )${name}="([^"]*)"`).exec(attributes)?.[1] ?? '');
    const bounds = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(read('bounds'));
    if (!bounds) return [];
    const [left, top, right, bottom] = bounds.slice(1).map(Number);
    return [{ label: read('content-desc'), text: read('text'), x: (left + right) / 2, y: (top + bottom) / 2, bottom }];
  });
}

/** Drives the app in an emulator, by what its screen says. */
export function android({ app, pictures }: { app: string; pictures: string }) {
  const serial = onlyEmulator();
  const run = (args: string[]) => execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
  const shell = (...args: string[]) => run(['shell', ...args]);
  const readScreen = () => screenOf(run);
  const keyboardShown = () => /mInputShown=true/.test(shell('dumpsys', 'input_method'));
  let taken = 0;

  const picture = (name: string) => {
    const file = join(pictures, `${String(++taken).padStart(2, '0')}-${name}.png`);
    writeFileSync(file, execFileSync(adb, ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 }));
  };

  async function until<T>(what: string, look: () => T | undefined, seconds = 60): Promise<T> {
    const end = Date.now() + seconds * 1000;
    for (;;) {
      const found = look();
      if (found !== undefined) return found;
      if (Date.now() > end) throw new Error(`Waited ${seconds} seconds for ${what}. The screen shows: ${screenText().join(' | ')}`);
      await sleep(1000);
    }
  }

  const screenText = () => readScreen().map(({ label, text }) => label || text).filter(Boolean);
  const named = (name: string) => (element: Element) => element.label === name || element.text === name;
  const tapAt = ({ x, y }: Element) => shell('input', 'tap', String(Math.round(x)), String(Math.round(y)));

  const device = {
    picture,
    until,
    /** Installs the app as new, without what an earlier run left in it. */
    install: (apk: string) => {
      if (shell('pm', 'list', 'packages', app).includes(`package:${app}`)) run(['uninstall', app]);
      run(['install', apk]);
    },
    forward: (port: number) => run(['reverse', `tcp:${port}`, `tcp:${port}`]),
    open: () => shell('am', 'start', '-n', `${app}/.MainActivity`),
    /** Opens a link as tapping it in a mail app would, once the app is trusted with the link's domain. */
    openLink: (link: string) =>
      shell('am', 'start', '-a', 'android.intent.action.VIEW', '-c', 'android.intent.category.BROWSABLE', '-d', `'${link}'`, app),
    see: (name: string, seconds?: number) => until(`"${name}"`, () => readScreen().find(named(name)), seconds),
    /** Taps the first of these to show, and says which it was. */
    async tapFirst(names: string[], seconds?: number) {
      const found = await until(names.map((name) => `"${name}"`).join(' or '), () => {
        const screen = readScreen();
        const name = names.find((name) => screen.some(named(name)));
        return name === undefined ? undefined : { name, element: screen.find(named(name))! };
      }, seconds);
      tapAt(found.element);
      return found.name;
    },
    tap: async (name: string, seconds?: number) => void tapAt(await device.see(name, seconds)),
    type: (text: string) => shell('input', 'text', `'${text.replaceAll(' ', '%s')}'`),
    keyboardOpen: () => until('the keyboard', () => (keyboardShown() ? true : undefined)),
    /** Waits for the keyboard to be open under all of this, not only under its middle, where a tap would land. */
    clearOfKeyboard: (name: string) =>
      until(`all of "${name}" above an open keyboard`, () => {
        const frame = /type=ime frame=\[\d+,(\d+)\]/.exec(shell('dumpsys', 'window', 'displays'));
        const element = readScreen().find(named(name));
        return keyboardShown() && frame && element && element.bottom <= Number(frame[1]) ? true : undefined;
      }, 10),
    windows: () => shell('dumpsys', 'window', 'displays'),
    typed: (name: string, text: string) => until(`"${text}" in ${name}`, () => readScreen().find((element) => named(name)(element) && element.text === text)),
    log: () => run(['logcat', '-d', '-v', 'time', '-s', 'ReactNativeJS:*', 'AndroidRuntime:E', 'DEBUG:*']),
    running: () => shell('ps', '-A', '-o', 'NAME').split('\n').some((name) => name.trim() === app),
  };
  return device;
}

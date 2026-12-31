import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

type Element = { label: string; text: string; x: number; y: number; bottom: number };

const adb = process.env.ANDROID_HOME ? join(process.env.ANDROID_HOME, 'platform-tools/adb') : 'adb';
const run = (args: string[]) => execFileSync(adb, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
const shell = (...args: string[]) => run(['shell', ...args]);

const unescape = (text: string) =>
  text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function readScreen(): Element[] {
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

/** Drives the app in the one emulator running, by what its screen says. */
export function android({ app, pictures }: { app: string; pictures: string }) {
  let taken = 0;

  const picture = (name: string) => {
    const file = join(pictures, `${String(++taken).padStart(2, '0')}-${name}.png`);
    writeFileSync(file, execFileSync(adb, ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 }));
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
    openLink: (link: string) => shell('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${link}'`, app),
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
    keyboardOpen: () => until('the keyboard', () => (/mInputShown=true/.test(shell('dumpsys', 'input_method')) ? true : undefined)),
    /** Waits for the keyboard to be under all of this, not only under its middle, where a tap would land. */
    clearOfKeyboard: (name: string) =>
      until(`all of "${name}" above the keyboard`, () => {
        const frame = /type=ime frame=\[\d+,(\d+)\]/.exec(shell('dumpsys', 'window', 'displays'));
        const element = readScreen().find(named(name));
        return frame && element && element.bottom <= Number(frame[1]) ? true : undefined;
      }, 10),
    windows: () => shell('dumpsys', 'window', 'displays'),
    typed: (name: string, text: string) => until(`"${text}" in ${name}`, () => readScreen().find((element) => named(name)(element) && element.text === text)),
    log: () => run(['logcat', '-d', '-v', 'time', '-s', 'ReactNativeJS:*', 'AndroidRuntime:E', 'DEBUG:*']),
    running: () => shell('ps', '-A', '-o', 'NAME').split('\n').some((name) => name.trim() === app),
  };
  return device;
}

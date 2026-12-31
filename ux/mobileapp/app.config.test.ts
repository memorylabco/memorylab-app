import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

type IntentFilter = { data?: { $: Record<string, string | undefined> }[] };

// What a build with this email link URL puts in Android's manifest and iOS's entitlements.
async function nativeSettings(emailLinkUrl: string) {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [require.resolve('expo/bin/cli'), 'config', '--type', 'introspect', '--json'],
    {
      cwd: __dirname,
      env: { ...process.env, EXPO_NO_DOTENV: '1', EXPO_PUBLIC_EMAIL_LINK_URL: emailLinkUrl },
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  const { android, ios } = JSON.parse(stdout)._internal.modResults;
  const [activity] = android.manifest.manifest.application[0].activity;
  return {
    intentFilters: activity['intent-filter'] as IntentFilter[],
    linkDomains: (ios.entitlements['com.apple.developer.associated-domains'] ?? []) as string[],
  };
}

// Android matches a filter's schemes, hosts and paths each against the whole filter, not one <data> at a time.
function androidOpens(intentFilters: IntentFilter[], url: string) {
  const { protocol, host, pathname } = new URL(url);
  return intentFilters.some(({ data = [] }) => {
    const values = (attribute: string) => data.flatMap(({ $ }) => $[`android:${attribute}`] ?? []);
    const prefixes = values('pathPrefix');
    return (
      values('scheme').includes(protocol.slice(0, -1)) &&
      values('host').includes(host) &&
      (prefixes.length === 0 || prefixes.some((prefix) => pathname.startsWith(prefix)))
    );
  });
}

describe('a build with an email link URL', () => {
  let build: Awaited<ReturnType<typeof nativeSettings>>;

  beforeAll(async () => {
    build = await nativeSettings('https://auth.memorylab.co/sign-in');
  }, 60_000);

  test.each([
    'https://auth.memorylab.co/__/auth/links?link=https%3A%2F%2Fmemorylab.co%2Flogin%3Fmode%3DsignIn%26oobCode%3Dx',
    'https://auth.memorylab.co/__/auth/links/more',
  ])('opens a sign-in link on Android: %s', (url) => {
    expect(androidOpens(build.intentFilters, url)).toBe(true);
  });

  test.each([
    'https://auth.memorylab.co/',
    'https://auth.memorylab.co/sign-in',
    'https://auth.memorylab.co/__/auth/handler?state=x',
    'https://auth.memorylab.co/__/auth/action?mode=resetPassword&oobCode=x',
    'https://memorylab.co/__/auth/links?link=x',
  ])('leaves any other address to the browser on Android: %s', (url) => {
    expect(androidOpens(build.intentFilters, url)).toBe(false);
  });

  test("claims the URL's domain on iOS", () => {
    expect(build.linkDomains).toEqual(['applinks:auth.memorylab.co']);
  });
});

describe('a build without an email link URL', () => {
  let build: Awaited<ReturnType<typeof nativeSettings>>;

  beforeAll(async () => {
    build = await nativeSettings('');
  }, 60_000);

  test('opens no web address on Android', () => {
    const hosts = build.intentFilters.flatMap(({ data = [] }) => data.flatMap(({ $ }) => $['android:host'] ?? []));
    expect(hosts).toEqual([]);
  });

  test('claims no domain on iOS', () => {
    expect(build.linkDomains).toEqual([]);
  });
});

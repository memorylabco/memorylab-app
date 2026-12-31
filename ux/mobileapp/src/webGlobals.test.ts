test('gives the app the Web Crypto API, which React Native lacks', () => {
  const runtime = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
  delete (globalThis as { crypto?: Crypto }).crypto;
  try {
    jest.isolateModules(() => require('./webGlobals'));

    expect(crypto.randomUUID()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(crypto.getRandomValues(new Uint8Array(32)).some((byte) => byte !== 0)).toBe(true);
  } finally {
    Object.defineProperty(globalThis, 'crypto', runtime);
  }
});

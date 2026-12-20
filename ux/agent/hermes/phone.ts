// The globals React Native and Expo add to Hermes before the phone's code runs, from the modules that add them.
// React Native's timers, queueMicrotask and performance are native, so the host gives them instead.
require('react-native/Libraries/Core/setUpGlobals');
require('react-native/Libraries/Core/setUpXHR');

// As expo/src/winter/runtime.native.ts installs them, but for fetch, which the test answers itself.
const { installGlobal: install } = require('expo/src/winter/installGlobal');
install('TextDecoderStream', () => require('expo/src/winter/TextDecoderStream').TextDecoderStream);
install('TextEncoderStream', () => require('expo/src/winter/TextDecoderStream').TextEncoderStream);
install('URL', () => require('expo/src/winter/url').URL);
install('URLSearchParams', () => require('expo/src/winter/url').URLSearchParams);
install('DOMException', () => require('expo/src/winter/DOMException').DOMException);
install('structuredClone', () => require('@ungap/structured-clone').default);

// The app's console writes to the device log.
const log = (...values: unknown[]) => (globalThis as unknown as { print(...values: unknown[]): void }).print(...values);
(globalThis as { console?: unknown }).console = { log, info: log, warn: log, error: log, debug: log, trace: log };

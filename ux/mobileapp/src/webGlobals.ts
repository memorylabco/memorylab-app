import { getRandomValues, randomUUID } from 'expo-crypto';

// LangChain makes its ids with the Web Crypto API.
(globalThis as { crypto?: Pick<Crypto, 'getRandomValues' | 'randomUUID'> }).crypto ??= {
  getRandomValues: getRandomValues as Crypto['getRandomValues'],
  randomUUID: randomUUID as Crypto['randomUUID'],
};

// Libraries that find a navigator read its userAgent, and React Native's navigator has none.
if (navigator.userAgent === undefined) {
  Object.defineProperty(navigator, 'userAgent', { value: 'ReactNative', configurable: true, enumerable: true });
}

import { getRandomValues, randomUUID } from 'expo-crypto';

// LangChain makes its ids with the Web Crypto API.
(globalThis as { crypto?: Pick<Crypto, 'getRandomValues' | 'randomUUID'> }).crypto ??= {
  getRandomValues: getRandomValues as Crypto['getRandomValues'],
  randomUUID: randomUUID as Crypto['randomUUID'],
};

import { forgetKept } from './kept';

// The build writes this as /sw.js where the service worker is off, to take the place of one installed before.
type Scope = {
  registration: { unregister(): Promise<boolean> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: { waitUntil(work: Promise<unknown>): void }) => void): void;
};
const scope = self as unknown as Scope;

scope.addEventListener('install', (event) => event.waitUntil(scope.skipWaiting()));
// Last, as WebKit can end a worker that has removed itself before it has deleted anything.
scope.addEventListener('activate', (event) => event.waitUntil(forgetKept().finally(() => scope.registration.unregister())));

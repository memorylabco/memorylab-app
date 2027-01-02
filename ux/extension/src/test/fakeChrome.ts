import { locks } from 'node:worker_threads';
import { vi } from 'vitest';

type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;
type Listener<Args extends unknown[]> = (...args: Args) => unknown;
type Sender = { id?: string; url?: string; origin?: string; tab?: { id: number } };

function event<Args extends unknown[]>() {
  const listeners = new Set<Listener<Args>>();
  return {
    listeners,
    addListener: (listener: Listener<Args>) => void listeners.add(listener),
    removeListener: (listener: Listener<Args>) => void listeners.delete(listener),
  };
}

// Chrome's extension APIs, as the panel and the worker of one installed extension share them.
export function installChrome() {
  const stored = new Map<string, unknown>();
  const storageChanged = event<[Changes, string]>();
  const messaged = event<[unknown, Sender, (reply: unknown) => void]>();
  const tabUpdated = event<[number, { status?: string }]>();
  const openedTabs: string[] = [];
  const closedTabs: number[] = [];
  const inMemory: Record<string, unknown> = {};

  const change = (key: string, newValue: unknown) => {
    const oldValue = stored.get(key);
    if (newValue === undefined) stored.delete(key);
    else stored.set(key, structuredClone(newValue));
    for (const listener of storageChanged.listeners) listener({ [key]: { oldValue, newValue } }, 'local');
  };

  // jsdom has no Web Locks.
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  vi.stubGlobal('chrome', {
    action: { onClicked: event() },
    sidePanel: { setPanelBehavior: async () => {}, open: async () => {} },
    tabs: {
      create: async ({ url }: { url: string }) => {
        openedTabs.push(url);
        return { id: 100 + openedTabs.length };
      },
      query: async () => [{ id: 1 }],
      onUpdated: tabUpdated,
      remove: async (id: number) => void closedTabs.push(id),
    },
    runtime: { onMessageExternal: messaged },
    storage: {
      onChanged: storageChanged,
      session: {
        get: async (key: string) => ({ [key]: inMemory[key] }),
        set: async (items: Record<string, unknown>) => void Object.assign(inMemory, items),
      },
      local: {
        setAccessLevel: async () => {},
        get: async (keys: string[]) =>
          Object.fromEntries(keys.filter((key) => stored.has(key)).map((key) => [key, structuredClone(stored.get(key))])),
        set: async (items: Record<string, unknown>) => Object.entries(items).forEach(([key, value]) => change(key, value)),
        remove: async (keys: string[]) => keys.filter((key) => stored.has(key)).forEach((key) => change(key, undefined)),
      },
    },
  });

  return {
    openedTabs,
    closedTabs,
    stored,
    // Chrome tells an extension that a tab loads another page, though not which.
    leavePage: (tab: number) => {
      for (const listener of tabUpdated.listeners) listener(tab, { status: 'loading' });
    },
    stopWorker: () => messaged.listeners.clear(),
    // What a page gets back, or undefined where no listener answers it.
    sendFrom: (sender: Sender, message: unknown) =>
      new Promise((resolve) => {
        const answering = [...messaged.listeners].map((listener) => listener(message, sender, resolve));
        if (!answering.includes(true)) resolve(undefined);
      }),
  };
}

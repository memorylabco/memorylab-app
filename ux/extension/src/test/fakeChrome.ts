import { locks } from 'node:worker_threads';
import { vi } from 'vitest';

type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;
type Listener<Args extends unknown[]> = (...args: Args) => unknown;
type Sender = { id?: string; url?: string; origin?: string };
type Tab = { id: number; windowId: number; title: string; url: string };
type MenuItem = { id: string; title: string; contexts: string[] };
type Injection = { target: { tabId: number; frameIds?: number[]; allFrames?: boolean }; func: () => unknown };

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
  const session = new Map<string, unknown>();
  const menuItems: MenuItem[] = [];
  const installed = event<[]>();
  const menuPressed = event<[{ menuItemId: string; selectionText?: string; frameId: number }, Tab]>();
  const commanded = event<[string, Tab]>();
  const openedPanels: number[] = [];
  const tab: Tab = { id: 7, windowId: 1, title: 'A page', url: 'https://site.example/page' };
  const storageChanged = event<[Changes, string]>();
  const messaged = event<[unknown, Sender, (reply: unknown) => void]>();
  const openedTabs: string[] = [];

  const area = (name: string, items: Map<string, unknown>) => {
    const change = (key: string, newValue: unknown) => {
      const oldValue = items.get(key);
      if (newValue === undefined) items.delete(key);
      else items.set(key, structuredClone(newValue));
      for (const listener of storageChanged.listeners) listener({ [key]: { oldValue, newValue } }, name);
    };
    return {
      setAccessLevel: async () => {},
      get: async (keys: string[]) =>
        Object.fromEntries(keys.filter((key) => items.has(key)).map((key) => [key, structuredClone(items.get(key))])),
      set: async (values: Record<string, unknown>) => Object.entries(values).forEach(([key, value]) => change(key, value)),
      remove: async (keys: string[]) => keys.filter((key) => items.has(key)).forEach((key) => change(key, undefined)),
    };
  };

  // jsdom has no Web Locks.
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  vi.stubGlobal('chrome', {
    action: { onClicked: event() },
    commands: { onCommand: commanded },
    contextMenus: {
      onClicked: menuPressed,
      create: (item: MenuItem) => {
        if (menuItems.some(({ id }) => id === item.id)) throw new Error(`Cannot create item with duplicate id ${item.id}`);
        menuItems.push(item);
      },
      removeAll: async () => void menuItems.splice(0),
    },
    sidePanel: {
      setPanelBehavior: async () => {},
      open: async ({ windowId }: { windowId: number }) => void openedPanels.push(windowId),
    },
    // The page read is the test's own document.
    scripting: {
      executeScript: async ({ target, func }: Injection) => {
        if (target.tabId !== tab.id || fake.unreadable) throw new Error('Cannot access contents of the page');
        const result = structuredClone(func());
        fake.afterRead?.();
        return [{ frameId: target.frameIds?.[0] ?? 0, result }];
      },
    },
    tabs: {
      get: async (id: number) => {
        if (id !== tab.id) throw new Error(`No tab with id: ${id}`);
        return { ...tab };
      },
      create: async ({ url }: { url: string }) => {
        openedTabs.push(url);
        return {};
      },
    },
    windows: { getCurrent: async () => ({ id: fake.window }) },
    runtime: { onMessageExternal: messaged, onInstalled: installed },
    storage: { onChanged: storageChanged, local: area('local', stored), session: area('session', session) },
  });

  const fake = {
    openedTabs,
    openedPanels,
    stored,
    tab,
    // What happens to the tab as soon as it has been read.
    afterRead: undefined as (() => void) | undefined,
    // The window the panel is in.
    window: 1,
    // As Chrome's own pages and its PDF viewer are.
    unreadable: false,
    install: () => installed.listeners.forEach((listener) => listener()),
    // Chrome shows an item for a selection only where there is one.
    rightClick(title: string, selectionText?: string) {
      const item = menuItems.find((each) => each.title === title && (each.contexts.includes('all') || (selectionText && each.contexts.includes('selection'))));
      if (!item) throw new Error(`The menu has no "${title}"`);
      for (const listener of menuPressed.listeners) listener({ menuItemId: item.id, selectionText, frameId: 0 }, { ...tab });
    },
    press: (command: string) => commanded.listeners.forEach((listener) => listener(command, { ...tab })),
    stopWorker: () => messaged.listeners.clear(),
    // What a page gets back, or undefined where no listener answers it.
    sendFrom: (sender: Sender, message: unknown) =>
      new Promise((resolve) => {
        const answering = [...messaged.listeners].map((listener) => listener(message, sender, resolve));
        if (!answering.includes(true)) resolve(undefined);
      }),
  };
  return fake;
}

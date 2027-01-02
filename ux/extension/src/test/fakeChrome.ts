import { locks } from 'node:worker_threads';
import { vi } from 'vitest';

type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;
type Listener<Args extends unknown[]> = (...args: Args) => unknown;
type Sender = { id?: string; url?: string; origin?: string; tab?: { id: number } };
type Tab = { id: number; windowId: number; title: string; url: string };
type MenuItem = { id: string; title: string; contexts: string[] };
type Port = { name: string; postMessage: (message: unknown) => void; disconnect: () => void; onMessage: unknown; onDisconnect: ReturnType<typeof event<[]>> };
type Injection = { target: { tabId: number; frameIds?: number[]; allFrames?: boolean }; func: (...args: unknown[]) => unknown; args?: unknown[] };

function event<Args extends unknown[]>() {
  const listeners = new Set<Listener<Args>>();
  return {
    listeners,
    addListener: (listener: Listener<Args>) => void listeners.add(listener),
    removeListener: (listener: Listener<Args>) => void listeners.delete(listener),
  };
}

function portsNamed(name: string) {
  const ends = [0, 1].map(() => ({ messaged: event<[unknown]>(), closed: event<[]>() }));
  return ends.map(({ messaged, closed }, end): Port => {
    const other = ends[1 - end]!;
    return {
      name,
      onMessage: messaged,
      onDisconnect: closed,
      postMessage: (message) => queueMicrotask(() => other.messaged.listeners.forEach((listener) => listener(message))),
      disconnect: () => other.closed.listeners.forEach((listener) => listener()),
    };
  });
}

// Chrome's extension APIs, as the panel and the worker of one installed extension share them.
export function installChrome() {
  // A new page has nothing an earlier one's scripts left.
  delete (globalThis as { memoryLabFollows?: boolean }).memoryLabFollows;
  const stored = new Map<string, unknown>();
  const session = new Map<string, unknown>();
  const menuItems: MenuItem[] = [];
  const installed = event<[{ reason: string }]>();
  const menuPressed = event<[{ menuItemId: string; selectionText?: string; frameId: number }, Tab]>();
  const commanded = event<[string, Tab]>();
  const openedPanels: number[] = [];
  const iconPressed = event<[Tab]>();
  const connected = event<[Port]>();
  const activated = event<[{ tabId: number; windowId: number }]>();
  const updated = event<[number, { status?: string }]>();
  const allowed = event<[]>();
  const disallowed = event<[]>();
  const connectedPages = new Set<Port>();
  const tab: Tab = { id: 7, windowId: 1, title: 'A page', url: 'https://site.example/page' };
  const tabs = [tab];
  // The tabs the person gave the extension access to, by using it there.
  const given = new Set<number>();
  let everySite = false;
  const canRead = (id: number) => !fake.unreadable && (everySite || given.has(id));
  const use = ({ id }: Tab) => void given.add(id);
  const tabWith = (id: number) => {
    const found = tabs.find((each) => each.id === id);
    if (!found) throw new Error(`No tab with id: ${id}`);
    const { title, url, ...rest } = found;
    return canRead(id) || fake.unreadable ? { ...found } : rest;
  };
  const storageChanged = event<[Changes, string]>();
  const messaged = event<[unknown, Sender, (reply: unknown) => void]>();
  const openedTabs: string[] = [];
  const closedTabs: number[] = [];

  const area = (name: string, items: Map<string, unknown>) => {
    const change = (key: string, newValue: unknown) => {
      const oldValue = items.get(key);
      if (newValue === undefined) items.delete(key);
      else items.set(key, structuredClone(newValue));
      for (const listener of storageChanged.listeners) listener({ [key]: { oldValue, newValue } }, name);
    };
    return {
      setAccessLevel: async () => {},
      get: async (keys: string | string[]) =>
        Object.fromEntries([keys].flat().filter((key) => items.has(key)).map((key) => [key, structuredClone(items.get(key))])),
      set: async (values: Record<string, unknown>) => Object.entries(values).forEach(([key, value]) => change(key, value)),
      remove: async (keys: string[]) => keys.filter((key) => items.has(key)).forEach((key) => change(key, undefined)),
    };
  };

  // jsdom has no Web Locks.
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  vi.stubGlobal('chrome', {
    action: { onClicked: iconPressed },
    commands: { onCommand: commanded, getAll: async () => [{ name: 'save-selection', shortcut: fake.shortcut }] },
    contextMenus: {
      onClicked: menuPressed,
      create: (item: MenuItem) => {
        if (menuItems.some(({ id }) => id === item.id)) throw new Error(`Cannot create item with duplicate id ${item.id}`);
        menuItems.push(item);
      },
      // It gives no promise before Chrome 123, and the extension runs from 116.
      removeAll: (done: () => void) => {
        menuItems.splice(0);
        queueMicrotask(done);
      },
    },
    sidePanel: {
      setPanelBehavior: async () => {},
      open: async ({ windowId }: { windowId: number }) => void openedPanels.push(windowId),
    },
    // The page read is the test's own document.
    scripting: {
      executeScript: async ({ target, func, args = [] }: Injection) => {
        if (!canRead(target.tabId)) throw new Error('Cannot access contents of the page');
        const beside = fake.panel?.parentElement;
        fake.panel?.remove();
        const shown = tabs.find(({ id }) => id === target.tabId)!;
        Object.defineProperty(document, 'URL', { value: shown.url, configurable: true });
        document.title = shown.title;
        const result = structuredClone(func(...args));
        beside?.append(fake.panel!);
        fake.afterRead?.();
        return [{ frameId: target.frameIds?.[0] ?? 0, result }];
      },
    },
    tabs: {
      onActivated: activated,
      onUpdated: updated,
      get: async (id: number) => tabWith(id),
      query: async ({ windowId = tab.windowId }: { active: true; windowId?: number; currentWindow?: true }) =>
        windowId === tab.windowId ? [tabWith(fake.activeTab)] : [],
      // Every tab shows the test's own document.
      connect: (_: number, { name }: { name: string }) => {
        const [panel, page] = portsNamed(name) as [Port, Port];
        connected.listeners.forEach((listener) => listener(page));
        connectedPages.add(page);
        return panel;
      },
      create: async ({ url }: { url: string }) => {
        openedTabs.push(url);
        return { id: 100 + openedTabs.length };
      },
      remove: async (id: number) => void closedTabs.push(id),
    },
    windows: { getCurrent: async () => ({ id: fake.window }) },
    permissions: {
      onAdded: allowed,
      onRemoved: disallowed,
      contains: async () => everySite,
      request: async ({ origins }: { origins: string[] }) => {
        fake.asked.push(origins);
        if (!fake.allows) return false;
        everySite = true;
        allowed.listeners.forEach((listener) => listener());
        return true;
      },
      remove: async () => {
        everySite = false;
        disallowed.listeners.forEach((listener) => listener());
        return true;
      },
    },
    runtime: { onMessageExternal: messaged, onInstalled: installed, onConnect: connected, getURL: (path: string) => `chrome-extension://memorylab/${path}` },
    storage: { onChanged: storageChanged, local: area('local', stored), session: area('session', session) },
  });

  const fake = {
    openedTabs,
    closedTabs,
    openedPanels,
    stored,
    tab,
    // The panel's own elements, where a page's text is read whole: the test's document holds both.
    panel: undefined as Element | undefined,
    // What happens to the tab as soon as it has been read.
    afterRead: undefined as (() => void) | undefined,
    // The sites it asked Chrome for access to, and whether the person allows it.
    asked: [] as string[][],
    allows: false,
    activeTab: tab.id,
    openTab: (other: Tab) => void tabs.push(other),
    activate(id: number) {
      fake.activeTab = id;
      activated.listeners.forEach((listener) => listener({ tabId: id, windowId: tab.windowId }));
    },
    // Chrome tells an extension that a tab loads another page, though not which.
    leavePage: (id: number) => updated.listeners.forEach((listener) => listener(id, { status: 'loading' })),
    // The page goes, with what ran in it. Another comes in its place, unless the tab closed.
    endPage({ closed = false } = {}) {
      for (const page of connectedPages) {
        page.disconnect();
        page.onDisconnect.listeners.forEach((listener) => listener());
      }
      connectedPages.clear();
      connected.listeners.clear();
      delete (globalThis as { memoryLabFollows?: boolean }).memoryLabFollows;
      if (!closed) updated.listeners.forEach((listener) => listener(tab.id, { status: 'complete' }));
    },
    pressIcon(on: Tab = tab) {
      use(on);
      iconPressed.listeners.forEach((listener) => listener({ ...on }));
    },
    // The window the panel is in.
    window: 1,
    // Empty where the person took it away.
    shortcut: '⌥⇧S',
    // As Chrome's own pages and its PDF viewer are.
    unreadable: false,
    install: (reason = 'install') => installed.listeners.forEach((listener) => listener({ reason })),
    // Chrome shows an item for a selection only where there is one.
    rightClick(title: string, selectionText?: string) {
      const item = menuItems.find((each) => each.title === title && (each.contexts.includes('all') || (selectionText && each.contexts.includes('selection'))));
      if (!item) throw new Error(`The menu has no "${title}"`);
      use(tab);
      for (const listener of menuPressed.listeners) listener({ menuItemId: item.id, selectionText, frameId: 0 }, { ...tab });
    },
    press(command: string) {
      use(tab);
      commanded.listeners.forEach((listener) => listener(command, { ...tab }));
    },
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

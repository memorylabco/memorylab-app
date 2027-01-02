/** The tab each window's panel was last opened on, which Chrome then lets the extension read. `at` changes as the same tab gives access again. */
export type Opened = Record<number, { tabId: number; at: number }>;

export const readOpened = async () => (await chrome.storage.session.get<{ opened?: Opened }>(['opened'])).opened ?? {};

/** Records that the person used the extension on a tab. */
export const openedOn = ({ id: tabId, windowId }: chrome.tabs.Tab) =>
  navigator.locks.request('opened', async () => {
    if (tabId === undefined || tabId < 0) return;
    await chrome.storage.session.set({ opened: { ...(await readOpened()), [windowId]: { tabId, at: Date.now() } } });
  });

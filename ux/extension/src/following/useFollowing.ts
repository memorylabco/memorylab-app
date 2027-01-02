import { useEffect, useState } from 'react';
import type { PageSelection } from '../saving/draft';
import { followSelection, selectionPort, type Told } from './followSelection';
import { readOpened } from './opened';

// The manifest asks for the same as an option.
const everySite = { origins: ['https://*/*', 'http://*/*'] };

/** Whether the person lets it follow every tab, which Chrome keeps as its access to every site. */
function useEveryTab() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    const check = () => void chrome.permissions.contains(everySite).then(setAllowed);
    check();
    chrome.permissions.onAdded.addListener(check);
    chrome.permissions.onRemoved.addListener(check);
    return () => {
      chrome.permissions.onAdded.removeListener(check);
      chrome.permissions.onRemoved.removeListener(check);
    };
  }, []);
  return allowed;
}

type Followed = { tabId: number; at: number };

/** The tab to follow: the one in front, or the one the panel was opened on. */
function useFollowedTab(everyTab: boolean) {
  const [followed, setFollowed] = useState<Followed>();
  useEffect(() => {
    let current = true;
    const find = async () => {
      const { id: windowId = -1 } = await chrome.windows.getCurrent();
      const [front] = everyTab ? await chrome.tabs.query({ active: true, windowId }) : [];
      const opened = everyTab ? front?.id !== undefined && { tabId: front.id, at: Date.now() } : (await readOpened())[windowId];
      if (!current) return;
      setFollowed((last) => {
        const next = opened || undefined;
        // Connecting again to the same page would bring back a quote the person took off.
        const isSame = last && next && last.tabId === next.tabId && (everyTab || next.at <= last.at);
        return isSame ? last : next;
      });
    };
    const opened = (changes: Record<string, unknown>, area: string) => {
      if (area === 'session' && changes.opened) void find();
    };
    // A new page has none of what ran in the last one.
    const loaded = (tabId: number, { status }: { status?: string }) => {
      if (status === 'complete') setFollowed((last) => (last?.tabId === tabId ? { tabId, at: Date.now() } : last));
    };
    void find();
    chrome.storage.onChanged.addListener(opened);
    if (everyTab) chrome.tabs.onActivated.addListener(find);
    chrome.tabs.onUpdated.addListener(loaded);
    return () => {
      current = false;
      chrome.storage.onChanged.removeListener(opened);
      chrome.tabs.onActivated.removeListener(find);
      chrome.tabs.onUpdated.removeListener(loaded);
    };
  }, [everyTab]);
  return followed;
}

const nothing: PageSelection = { selection: '', before: '', after: '', pageTitle: '' };

const isWeb = (url: string | undefined): url is string => !!url && /^https?:/.test(url);

/**
 * What is selected on the tab it follows, as it changes: '' for nothing. `found` marks what was selected there before. `site` names the tab's site while it can read
 * it. Nothing it reads leaves the browser.
 */
export function useFollowing(onSelected: (selection: PageSelection, found: boolean) => void) {
  const everyTab = useEveryTab();
  const followed = useFollowedTab(everyTab);
  const [site, setSite] = useState<string>();

  useEffect(() => {
    const leave = () => {
      setSite(undefined);
      onSelected(nothing, false);
    };
    leave();
    if (!followed) return;
    const { tabId } = followed;
    let port: chrome.runtime.Port | undefined;
    let current = true;
    void (async () => {
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: followSelection, args: [selectionPort] });
      const { url } = await chrome.tabs.get(tabId);
      if (!current) return;
      port = chrome.tabs.connect(tabId, { name: selectionPort });
      // The tab closed, or went to another page.
      port.onDisconnect.addListener(() => {
        if (current) leave();
        current = false;
      });
      port.onMessage.addListener(async ({ selection, found }: Told) => {
        // The page can have changed its own title and address since.
        const { url, title = '' } = await chrome.tabs.get(tabId);
        if (current) onSelected({ selection, before: '', after: '', pageTitle: title, ...(isWeb(url) ? { url } : {}) }, found);
      });
      setSite(isWeb(url) ? new URL(url).host : 'this page');
      // Chrome's own pages can't be read, nor can a tab that has gone to another site since.
    })().catch(() => {});
    return () => {
      current = false;
      port?.disconnect();
    };
  }, [followed]);

  return {
    site,
    everyTab,
    // Chrome asks the person, and only straight from a press.
    followEveryTab: () => void chrome.permissions.request(everySite),
    followOneTab: () => void chrome.permissions.remove(everySite),
  };
}

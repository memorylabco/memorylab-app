import { openedOn } from '../following/opened';
import { currentAccount } from '../session/session';
import { practised } from '../welcome/practice';
import type { PageSelection } from './draft';
import { addSave } from './pending';
import { readSelection, withinCap } from './readSelection';

// The manifest names the shortcut's command the same.
const saveSelection = 'save-selection';

type Frames = { frameIds: number[] } | { allFrames: true };

async function readPage(tabId: number, frames: Frames, selectedText: string): Promise<PageSelection> {
  // Both are asked for at once, as the tab can go to another page, or close, while it is read.
  const [{ title = '', url = '' }, readings] = await Promise.all([
    chrome.tabs.get(tabId).catch((): Partial<chrome.tabs.Tab> => ({})),
    chrome.scripting
      .executeScript({ target: { tabId, ...frames }, func: readSelection, args: ['allFrames' in frames] })
      // Chrome's own pages, its PDF viewer and another site's frame can't be read.
      .catch(() => []),
  ]);
  const read = readings.flatMap(({ result }) => result ?? [])[0];
  return {
    ...withinCap(read ?? { selection: selectedText.trim(), before: '', after: '' }),
    pageTitle: title,
    ...(/^https?:/.test(url) ? { url } : {}),
  };
}

async function save(tab: chrome.tabs.Tab, frames: Frames, selectedText = '') {
  const { id: tabId, windowId, url } = tab;
  // A selection in the panel itself has no tab.
  if (tabId === undefined || tabId < 0) return;
  // Chrome opens it only straight from the press, before anything is waited for.
  chrome.sidePanel.open({ windowId }).catch(() => {});
  void openedOn(tab);
  if (practised(url)) return;
  const [page, account] = await Promise.all([readPage(tabId, frames, selectedText), currentAccount()]);
  const now = Date.now();
  await addSave({ id: crypto.randomUUID(), windowId, createdAt: now, askedAt: now, ...(account ? { account } : {}), page });
}

/** Saves what is selected on a page from the right-click menu and the keyboard shortcut. */
export function saveFromPages() {
  // At each start, as Chrome can take an update while it is closed and then not say so.
  void chrome.contextMenus
    .removeAll()
    .then(() => chrome.contextMenus.create({ id: saveSelection, title: 'Save to Memory Lab', contexts: ['selection'] }));
  chrome.contextMenus.onClicked.addListener(({ menuItemId, frameId, selectionText }, tab) => {
    if (menuItemId === saveSelection && tab) void save(tab, { frameIds: [frameId ?? 0] }, selectionText);
  });
  chrome.commands.onCommand.addListener((command, tab) => {
    if (command === saveSelection && tab) void save(tab, { allFrames: true });
  });
}

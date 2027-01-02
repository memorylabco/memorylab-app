/** As much of a page as the content API reads. */
const longestPage = 30_000;

/** Runs in the page, so it can use nothing from outside itself. The tab can go to another page as soon as it returns. */
function read() {
  const enough = 200;
  // The innerText of an element that isn't shown is all it holds, its scripts too.
  const textOf = (element: HTMLElement) => (element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ? element.innerText.trim() : '');
  const texts = [...document.querySelectorAll<HTMLElement>('main, [role="main"], article')].map(textOf);
  const longest = texts.reduce((found, text) => (text.length > found.length ? text : found), '');
  return { text: longest.length >= enough ? longest : textOf(document.body), title: document.title, url: document.URL };
}

export type PageText = { text: string; pageTitle: string; url?: string };

/** Reads the main text of the tab in front, or nothing where Chrome doesn't let the extension read it. */
export async function readPage(): Promise<PageText | undefined> {
  const { id: windowId } = await chrome.windows.getCurrent();
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (tab?.id === undefined) return undefined;
  const readings = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: read }).catch(() => []);
  const page = readings[0]?.result;
  if (!page) return undefined;
  const { text, title, url } = page;
  return { text: text.slice(0, longestPage), pageTitle: title, ...(/^https?:/.test(url) ? { url } : {}) };
}

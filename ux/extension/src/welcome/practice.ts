const welcomePage = () => chrome.runtime.getURL('welcome.html');

/** Opens the tour, from its start and with its practice not done yet. */
export function openWelcome() {
  endPractice();
  void chrome.tabs.create({ url: welcomePage() });
}

/** Opens the welcome tab once the extension is installed, and not when it is updated. */
export function welcomeOnInstall() {
  chrome.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') openWelcome();
  });
}

export const endPractice = () => void chrome.storage.session.remove(['practice']);

/** Whether a save on the page at `url` is the welcome tab's practice, which the panel then shows instead of saving anything. */
export function practised(url: string | undefined) {
  const practice = url === welcomePage();
  if (practice) void chrome.storage.session.set({ practice });
  else endPractice();
  return practice;
}

/** Calls `listener` with whether the practice save was the last one, now and on every change. Returns how to stop. */
export function watchPractice(listener: (practice: boolean) => void) {
  const tell = () =>
    void chrome.storage.session.get<{ practice?: boolean }>(['practice']).then(({ practice }) => listener(!!practice));
  const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'session' && changes.practice) tell();
  };
  chrome.storage.onChanged.addListener(changed);
  tell();
  return () => chrome.storage.onChanged.removeListener(changed);
}

export const selectionPort = 'selection';

/** What a page tells the panel. `found` is what was selected before the panel connected. */
export type Told = { selection: string; found: boolean };

/** Runs in the page, so it can use nothing from outside itself. While a panel is connected, it tells it what is selected. */
export function followSelection(name: string) {
  const page = globalThis as { memoryLabFollows?: boolean };
  if (page.memoryLabFollows) return;
  page.memoryLabFollows = true;

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== name) return;
    let settling: ReturnType<typeof setTimeout> | undefined;
    const selected = () => getSelection()?.toString().trim() ?? '';
    const tell = (found: boolean) => port.postMessage({ selection: selected(), found } satisfies Told);
    const changed = () => {
      clearTimeout(settling);
      settling = setTimeout(() => tell(false), 150);
    };
    document.addEventListener('selectionchange', changed);
    port.onDisconnect.addListener(() => {
      clearTimeout(settling);
      document.removeEventListener('selectionchange', changed);
    });
    // Each frame keeps its own selection, so only the one the person is in says what it has.
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const isIn = !/^I?FRAME$/.test(active?.tagName ?? '') && (window === window.top || document.hasFocus());
    if (isIn && selected()) tell(true);
  });
}

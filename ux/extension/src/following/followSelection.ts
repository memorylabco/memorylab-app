export const selectionPort = 'selection';

/** Runs in the page, so it can use nothing from outside itself. While a panel is connected, it tells it what is selected. */
export function followSelection(name: string) {
  const page = globalThis as { memoryLabFollows?: boolean };
  if (page.memoryLabFollows) return;
  page.memoryLabFollows = true;

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== name) return;
    let settling: ReturnType<typeof setTimeout> | undefined;
    const selected = () => getSelection()?.toString().trim() ?? '';
    const changed = () => {
      clearTimeout(settling);
      settling = setTimeout(() => port.postMessage(selected()), 150);
    };
    document.addEventListener('selectionchange', changed);
    port.onDisconnect.addListener(() => {
      clearTimeout(settling);
      document.removeEventListener('selectionchange', changed);
    });
    // A page's other frames have nothing selected.
    if (selected()) port.postMessage(selected());
  });
}

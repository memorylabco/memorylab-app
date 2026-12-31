/** Runs `act` as soon as something matching the selector is drawn, before React runs the effects it leaves for later. */
export function asDrawn(selector: string, act: () => void) {
  const observer = new MutationObserver(() => {
    if (!document.querySelector(selector)) return;
    observer.disconnect();
    act();
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

/** Marks a long table's frame as narrow, for the styles that leave columns out of it. */
export function markWidth(frame: HTMLElement | null) {
  if (!frame || typeof ResizeObserver === 'undefined') return;
  // A container query here makes Safari lay out the page without its new rows, which can scroll it away from them.
  const observer = new ResizeObserver(([entry]) => {
    const { width } = entry!.contentRect;
    frame.toggleAttribute('data-narrow', width <= 760);
    frame.toggleAttribute('data-narrowest', width <= 560);
  });
  observer.observe(frame);
  return () => observer.disconnect();
}

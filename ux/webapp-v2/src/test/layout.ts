// jsdom lays nothing out, and ProseMirror measures the caret to scroll it into view and to map a click to a position.
// These answer as a page with nothing on screen would, so a click falls back to the selection the browser sets.

if (typeof document !== 'undefined') {
  const noRects = () => [] as unknown as DOMRectList;

  Element.prototype.getClientRects ??= noRects;
  Range.prototype.getClientRects ??= noRects;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(0, 0, 0, 0);
  document.elementFromPoint ??= () => null;
  Selection.prototype.modify ??= () => {};
}

// Nor does it draw, or ever resize anything.
if (typeof window !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

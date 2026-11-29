/**
 * Creates a virtual anchor element for MUI Popover/Menu positioning anchored to a
 * ProseMirror document position or selection range.
 *
 * Cursor anchor (single position — zero-width rect):
 *   createVirtualAnchor(view, pos)
 *
 * Selection anchor (bounding box of a text range):
 *   createVirtualAnchor(view, from, to)
 *
 * @param {EditorView} view  - Tiptap/ProseMirror editor view
 * @param {number}     from  - Start position (or single cursor pos when `to` is omitted)
 * @param {number}    [to]   - End position for selection-range anchors
 * @returns {{ getBoundingClientRect: Function, nodeType: 1 }}
 */
export const createVirtualAnchor = (view, from, to) => {
  // Snapshot coordinates eagerly at creation time. MUI Popover calls
  // getBoundingClientRect() during its positioning pass, which on iOS may
  // happen after focus/keyboard changes have shifted the scroll position —
  // causing coordsAtPos to return stale or incorrect coordinates.
  let rect;
  if (to != null) {
    const f = view.coordsAtPos(from);
    const t = view.coordsAtPos(to, -1); // side=-1: end of line, not start of next
    rect = {
      top: f.top, left: f.left,
      bottom: t.bottom, right: t.right,
      width: t.right - f.left, height: t.bottom - f.top,
      x: f.left, y: f.top,
    };
  } else {
    const c = view.coordsAtPos(from);
    rect = {
      top: c.top, left: c.left,
      bottom: c.bottom, right: c.left,
      width: 0, height: c.bottom - c.top,
      x: c.left, y: c.top,
    };
  }

  return {
    getBoundingClientRect: () => rect,
    nodeType: 1,
  };
};

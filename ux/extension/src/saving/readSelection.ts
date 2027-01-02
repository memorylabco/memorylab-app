/** What a page says is selected in it, with about a paragraph on either side. */
export type Selected = { selection: string; before: string; after: string };

/**
 * Runs in the page, so it can use nothing from outside itself. Each frame keeps its own selection, so where any frame
 * can be meant, only the one the person is in gives its own.
 */
export function readSelection(anyFrame: boolean): Selected | null {
  const longest = 1500;
  const enough = 200;

  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  const isIn = !/^I?FRAME$/.test(active?.tagName ?? '') && (window === window.top || document.hasFocus());
  if (anyFrame && !isIn) return null;

  const selected = getSelection();
  const selection = selected?.toString().trim();
  if (!selected?.rangeCount || !selection) return null;
  const range = selected.getRangeAt(0);

  const blockOf = (node: Node) => {
    let element = node.parentElement;
    while (element && /^(inline|contents)/.test(getComputedStyle(element).display)) element = element.parentElement;
    return element;
  };
  const isShown = ({ parentElement: parent }: Node) =>
    !!parent && !parent.closest('script, style, noscript, textarea, select') && parent.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });

  const before: [Node, string][] = [];
  const after: [Node, string][] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // Only a line break separates the text on either side of it.
    if (node instanceof Element && node.tagName !== 'BR') continue;
    const data = node instanceof Text ? node.data : ' ';
    if (node === range.startContainer) before.push([node, data.slice(0, range.startOffset)]);
    else if (range.comparePoint(node, node instanceof Text ? node.length : 0) < 0) before.push([node, data]);
    if (node === range.endContainer) after.push([node, data.slice(range.endOffset)]);
    else if (range.comparePoint(node, 0) > 0) after.push([node, data]);
  }

  // Goes outwards from the selection by whole blocks, until it has about a paragraph.
  const gather = (pieces: [Node, string][], join: (text: string, next: string) => string) => {
    let text = '';
    let block: Element | null | undefined;
    for (const [node, data] of pieces) {
      const piece = data.replace(/\s+/g, ' ');
      if (!piece || !isShown(node)) continue;
      if (piece === ' ') {
        text = join(text, piece);
        continue;
      }
      const own = blockOf(node);
      if (block && own !== block) {
        if (text.trim().length >= enough) break;
        text = join(text, '\n');
      }
      block = own;
      text = join(text, piece);
      if (text.length > longest * 2) break;
    }
    return text.replace(/ *\n */g, '\n').replace(/ +/g, ' ').trim();
  };

  return {
    selection,
    before: gather(before.reverse(), (text, next) => next + text),
    after: gather(after, (text, next) => text + next),
  };
}

const mostAround = 1500;

/** Keeps the text nearest the selection, half on each side, or more on one where the other is short. */
export function withinCap({ selection, before, after }: Selected): Selected {
  const half = mostAround / 2;
  const kept = Math.min(before.length, Math.max(half, mostAround - after.length));
  return { selection, before: before.slice(before.length - kept), after: after.slice(0, mostAround - kept) };
}

type Outline = { id: string; title: unknown; parentId: unknown };

export type PageNode = { id: string; title: string; children: PageNode[] };

const titled = (title: unknown) => (typeof title === 'string' && title.trim() ? title : 'Untitled page');

const byTitle = (a: PageNode, b: PageNode) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

// The pages from the top of the tree down to the one with this id, or none if it isn't there.
export function pageTrail(pages: PageNode[], id: string): PageNode[] {
  for (const page of pages) {
    if (page.id === id) return [page];
    const below = pageTrail(page.children, id);
    if (below.length > 0) return [page, ...below];
  }
  return [];
}

// A page whose parent isn't listed, archived or deleted or never synced, goes at the top.
export function pageTree(pages: Outline[]): PageNode[] {
  const ids = new Set(pages.map((page) => page.id));
  const below = new Map<string | null, Outline[]>();
  for (const page of pages) {
    const parent = typeof page.parentId === 'string' && ids.has(page.parentId) ? page.parentId : null;
    below.set(parent, [...(below.get(parent) ?? []), page]);
  }
  const placed = new Set<string>();
  const nodes = (level: Outline[]): PageNode[] =>
    level
      .filter((page) => !placed.has(page.id))
      .map((page) => {
        placed.add(page.id);
        return { id: page.id, title: titled(page.title), children: [] as PageNode[] };
      })
      .sort(byTitle)
      .map((node) => ({ ...node, children: nodes(below.get(node.id) ?? []) }));
  const roots = nodes(below.get(null) ?? []);
  // Pages whose parents form a loop have no way down from the top.
  const looped = nodes(pages.filter((page) => !placed.has(page.id)));
  return [...roots, ...looped].sort(byTitle);
}

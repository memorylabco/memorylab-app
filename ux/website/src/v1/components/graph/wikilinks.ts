/**
 * Wikilink syntax parsing — pure string-in, ids-out. Knows nothing about notes,
 * graphs, or ghosts; that's graphModel.ts's job, built on top of these.
 *
 * Two wikilink syntaxes appear in note content:
 *   Resolved: [[noteId|Display Text]] — capture group is a real note id
 *   Pending:  [[Title]]               — capture group is a title with no matching note
 */

const RESOLVED_LINK_RE = /\[\[([^\]|]+)\|[^\]]+\]\]/g;
const PENDING_LINK_RE = /\[\[([^\]|]+)\]\]/g;

/** Ids of every resolved [[noteId|text]] link target in `content`. */
export function extractResolvedLinkIds(content: string | undefined): string[] {
  if (!content) return [];
  const ids: string[] = [];
  let match;
  const re = new RegExp(RESOLVED_LINK_RE.source, 'g');
  while ((match = re.exec(content)) !== null) ids.push(match[1]);
  return ids;
}

/** Titles of every pending [[Title]] (no pipe) reference in `content`. */
export function extractPendingLinkTitles(content: string | undefined): string[] {
  if (!content) return [];
  const titles: string[] = [];
  let match;
  const re = new RegExp(PENDING_LINK_RE.source, 'g');
  while ((match = re.exec(content)) !== null) titles.push(match[1]);
  return titles;
}

/**
 * Every link target in `content`, resolved and pending combined — resolved
 * targets are real note ids, pending targets are returned as `pending:<title>`.
 */
export function extractAllLinkTargets(content: string | undefined): string[] {
  return [
    ...extractResolvedLinkIds(content),
    ...extractPendingLinkTitles(content).map(title => `pending:${title}`),
  ];
}

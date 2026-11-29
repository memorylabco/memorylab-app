/**
 * Turns a set of notes into the node/link/degree data NoteGraph's simulation needs.
 * Built on top of wikilinks.ts (raw syntax parsing) — NoteGraph only talks to this
 * module, never to wikilinks.ts directly.
 */

import { extractAllLinkTargets, extractPendingLinkTitles } from './wikilinks';

export interface LinkableNote {
  id: string;
  content?: string;
}

export interface GraphLink {
  source: string;
  target: string;
}

/**
 * Map of `pending:<title>` -> title for every unresolved [[Title]] reference across
 * `notes` that doesn't match a real note id — the set of ghost nodes that should exist.
 */
export function findGhostTitles(notes: LinkableNote[], realNoteIds: Set<string>): Map<string, string> {
  const ghostTitles = new Map<string, string>();
  notes.forEach(note => {
    extractPendingLinkTitles(note.content).forEach(title => {
      const targetId = `pending:${title}`;
      if (!realNoteIds.has(targetId)) ghostTitles.set(targetId, title);
    });
  });
  return ghostTitles;
}

/**
 * Builds links from `notes` to any of their link targets that exist in `allNodeIds`
 * (real notes or ghosts) — a target outside that set or a self-link is silently dropped.
 */
export function buildLinks(notes: LinkableNote[], allNodeIds: Set<string>): GraphLink[] {
  const links: GraphLink[] = [];
  notes.forEach(note => {
    extractAllLinkTargets(note.content).forEach(targetId => {
      if (allNodeIds.has(targetId) && targetId !== note.id) {
        links.push({ source: note.id, target: targetId });
      }
    });
  });
  return links;
}

/** id -> link count, counting both endpoints of every link. Used to size nodes by connectivity. */
export function buildDegreeMap(links: GraphLink[]): Map<string, number> {
  const degreeMap = new Map<string, number>();
  links.forEach(({ source, target }) => {
    degreeMap.set(source, (degreeMap.get(source) ?? 0) + 1);
    degreeMap.set(target, (degreeMap.get(target) ?? 0) + 1);
  });
  return degreeMap;
}

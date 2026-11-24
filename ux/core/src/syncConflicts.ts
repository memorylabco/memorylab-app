import type { ContentDocument } from './contentDocument';

export interface PushRow {
  newDocumentState: ContentDocument;
  assumedMasterState?: ContentDocument | null;
}

// A pull can change only the ETag.
export function sameRevision(a: ContentDocument, b: ContentDocument): boolean {
  return a.updatedAt === b.updatedAt && a.serverEtag === b.serverEtag;
}

/** The copy a conflict keeps: the later `updatedAt`, and the server's copy on a tie. */
export function laterWrite<T extends ContentDocument>(local: T, server: T): T {
  return local.updatedAt > server.updatedAt ? local : server;
}

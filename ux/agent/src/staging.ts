import type { ContentDocument } from '@memorylab/core';

import { isStageable, stagedDocumentId, stagedUserId, type StagedWrite } from './changes';
import type { AgentStorage } from './context';

type Fields = Record<string, unknown>;

// Close enough to what the write will store for the turn's later tools to read.
function written(doc: ContentDocument | undefined, { name, args }: StagedWrite): ContentDocument | undefined {
  switch (name) {
    case 'createNote':
      return { ...(args[2] as Fields), id: args[1] as string, userId: args[0] as string, contentType: 'note', _deleted: false } as ContentDocument;
    case 'createDocument':
      return { ...(args[0] as ContentDocument), _deleted: false };
    case 'updateDocument':
      return doc && { ...doc, ...(args[2] as Fields) };
    case 'archiveNote':
      return doc && { ...doc, isArchived: true };
    case 'deleteDocument':
      return doc && { ...doc, _deleted: true };
  }
}

/**
 * Storage for the agent's tools that, while a batch is open, holds back their writes instead of making them, and
 * answers their reads of a document with the batch's writes on top.
 */
export function stagingStorage(storage: AgentStorage) {
  let batch: StagedWrite[] | null = null;

  // Such a document's id changes when the batch is made for real, so it is marked as only proposed.
  const madeIn = (writes: StagedWrite[], contentType: string) =>
    writes.flatMap((write) => {
      const doc = write.name === 'createDocument' ? written(undefined, write) : undefined;
      return doc?.contentType === contentType ? [{ ...doc, proposed: true }] : [];
    });

  async function staged(writes: StagedWrite[], userId: string, id: string) {
    const own = writes.filter((write) => stagedDocumentId(write) === id);
    const created = own[0] && (own[0].name === 'createNote' || own[0].name === 'createDocument');
    let doc = created ? undefined : await storage.read('getDocument', userId, id);
    for (const write of own) doc = written(doc, write);
    return doc?._deleted ? undefined : doc;
  }

  const tools: AgentStorage = {
    read: (async (name: string, ...args: unknown[]) => {
      if (batch && name === 'getDocument') return staged(batch, args[0] as string, args[1] as string);
      const stored = await (storage.read as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args);
      return batch && name === 'decks' ? [...(stored as ContentDocument[]), ...madeIn(batch, 'deck')] : stored;
    }) as AgentStorage['read'],
    write: (async (name: string, ...args: unknown[]) => {
      if (!batch) return (storage.write as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args);
      if (!isStageable(name)) throw new Error(`No Study AI change ${name}`);
      const write: StagedWrite = { name, args: structuredClone(args) };
      batch.push(write);
      return staged(batch, stagedUserId(write), stagedDocumentId(write));
    }) as AgentStorage['write'],
  };

  return {
    tools,
    open() {
      batch = [];
    },
    /** How many writes the batch holds, to drop those a failed tool made with `dropAfter`. */
    size: () => batch?.length ?? 0,
    dropAfter(size: number) {
      batch?.splice(size);
    },
    /** Closes the batch and returns its writes. */
    close(): StagedWrite[] {
      const writes = batch ?? [];
      batch = null;
      return writes;
    },
  };
}

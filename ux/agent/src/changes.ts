import type { ContentDocument } from '@memorylab/core';
import { archiveNote, createDocument, createNote, deleteDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

/** The storage writes the Study AI's tools make. */
export const stageable = { archiveNote, createDocument, createNote, deleteDocument, updateDocument };

export type StagedName = keyof typeof stageable;

/** A write a tool asked for, held back until its turn's batch is applied. */
export type StagedWrite = { name: StagedName; args: unknown[] };

/** A document a batch changed; `before` is null when the batch made it. */
export type AppliedChange = { id: string; before: ContentDocument | null; after: ContentDocument };

export type AppliedBatch = { id: string; changes: AppliedChange[] };

export const isStageable = (name: string): name is StagedName => Object.hasOwn(stageable, name);

export function stagedDocumentId({ name, args }: StagedWrite): string {
  return name === 'createDocument' ? (args[0] as { id: string }).id : (args[1] as string);
}

export function stagedUserId({ name, args }: StagedWrite): string {
  return name === 'createDocument' ? (args[0] as { userId: string }).userId : (args[0] as string);
}

function storedDocument(db: Database, userId: string, id: string): ContentDocument | undefined {
  return db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, userId), eq(content.id, id)))
    .get()?.document;
}

type StorageFunction = (db: Database, ...args: unknown[]) => unknown;

/** Applies a turn's approved writes; the storage worker's transaction for the call means a failed one changes nothing. */
export function applyStudyAiChanges(db: Database, userId: string, writes: StagedWrite[]): AppliedChange[] {
  const before = new Map<string, ContentDocument | null>();
  for (const write of writes) {
    if (!isStageable(write.name)) throw new Error(`No Study AI change ${write.name}`);
    if (stagedUserId(write) !== userId) throw new Error("A change to another account's content");
    const id = stagedDocumentId(write);
    if (!before.has(id)) before.set(id, storedDocument(db, userId, id) ?? null);
    (stageable[write.name] as StorageFunction)(db, ...write.args);
  }
  return [...before].map(([id, was]) => ({ id, before: was, after: storedDocument(db, userId, id)! }));
}

// Every write sets updatedAt, one that isn't an edit sets lastEdit, and a sync can change only the ETag.
const uncompared = ['updatedAt', 'lastEdit', 'serverEtag'];
const compared = (field: string) => !uncompared.includes(field) && (!field.startsWith('_') || field === '_deleted');

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

const fieldsOf = (...docs: object[]) => [...new Set(docs.flatMap((doc) => Object.keys(doc)))].filter(compared);

/**
 * Puts back each field a batch changed that still holds the batch's value, and deletes each document it made that no one
 * has edited since. `kept` counts the documents left with a newer edit, from a sync or another tab.
 */
export function undoStudyAiChanges(db: Database, userId: string, changes: AppliedChange[]): { kept: number } {
  let kept = 0;
  for (const { id, before, after } of changes) {
    const current = storedDocument(db, userId, id) as Record<string, unknown> | undefined;
    if (!current) continue;
    const made = after as Record<string, unknown>;
    if (before === null) {
      if (current._deleted === true) continue;
      if (fieldsOf(made, current).every((field) => same(current[field], made[field]))) deleteDocument(db, userId, id);
      else kept++;
      continue;
    }
    const was = before as Record<string, unknown>;
    const restore: Record<string, unknown> = {};
    let changedSince = false;
    for (const field of fieldsOf(was, made)) {
      if (same(was[field], made[field])) continue;
      if (same(current[field], made[field])) restore[field] = was[field];
      else changedSince = true;
    }
    if (Object.keys(restore).length > 0) updateDocument(db, userId, id, restore);
    if (changedSince) kept++;
  }
  return { kept };
}

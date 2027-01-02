import { withoutDraft, type ContentDocument } from '@memorylab/core';
import {
  agentCheckpoint,
  archiveNote,
  createDocument,
  createNote,
  deleteDocument,
  keepNoteConnections,
  saveAgentCheckpoint,
  updateDocument,
  type Database,
} from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { and, eq } from 'drizzle-orm';

const createStudyAiNote: typeof createNote = (db, userId, id, fields) => createNote(db, userId, id, { ...fields, captureMethod: 'studyAi' });

/** The storage writes the Study AI's tools make. */
export const stageable = { archiveNote, createDocument, createNote: createStudyAiNote, deleteDocument, updateDocument };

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

/** A turn whose changes this device was to save, by its thread and the model's message that asked for them. */
export type Turn = { threadId: string; message: string };

/** What a turn's changes did, and what its thread keeps of them. */
export type AppliedTurn = { batch: string; changes: AppliedChange[]; output: string };

// Kept with the checkpoints that stay on this device, under a name no step of the agent uses. A thread has one at a time.
const TURN = 'applied-turn';

/** Whether this device saved a turn's changes, only started to, or, when undefined, can't say. */
export function studyAiTurn(db: Database, userId: string, { threadId, message }: Turn): AppliedTurn | 'started' | undefined {
  const kept = agentCheckpoint(db, userId, threadId, TURN);
  if (kept?.checkpointId !== message) return undefined;
  return kept.checkpoint ? (JSON.parse(kept.checkpoint) as AppliedTurn) : 'started';
}

const keepTurn = (db: Database, userId: string, { threadId, message }: Turn, applied?: AppliedTurn) =>
  saveAgentCheckpoint(db, userId, { threadId, namespace: TURN, checkpointId: message, checkpoint: applied ? JSON.stringify(applied) : '', metadata: '' });

/** Records that this device is about to save a turn's changes, so that finding none saved means none were. */
export function startStudyAiTurn(db: Database, userId: string, turn: Turn): void {
  if (!studyAiTurn(db, userId, turn)) keepTurn(db, userId, turn);
}

/**
 * Applies a turn's approved writes and records that it did, together, so a page that closes leaves both or neither. A
 * turn applied before is left as it is, and gives what it gave then.
 */
export function applyStudyAiTurn(db: Database, userId: string, turn: Turn, writes: StagedWrite[], { batch, output }: { batch: string; output: string }): AppliedTurn {
  const before = studyAiTurn(db, userId, turn);
  if (before && before !== 'started') return before;
  const applied = { batch, changes: applyStudyAiChanges(db, userId, writes), output };
  keepTurn(db, userId, turn, applied);
  return applied;
}

// Every write sets updatedAt, one that isn't an edit sets lastEdit, a sync can change only the ETag, and another draft of a card is no one's edit.
const uncompared = ['updatedAt', 'lastEdit', 'serverEtag', 'exerciseRewrites'];
const compared = (field: string) => !uncompared.includes(field) && (!field.startsWith('_') || field === '_deleted');

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

const deletedBy = ({ before, after }: AppliedChange) => before !== null && before._deleted !== true && after._deleted === true;

const fieldsOf = (...docs: object[]) => [...new Set(docs.flatMap((doc) => Object.keys(doc)))].filter(compared);

/**
 * Puts back each field a batch changed that still holds the batch's value, and deletes each document it made that no one
 * has edited since. A deleted note comes back with its connections. `kept` counts the documents left with a newer edit,
 * from a sync or another tab.
 */
export function undoStudyAiChanges(db: Database, userId: string, changes: AppliedChange[]): { kept: number } {
  let kept = 0;
  for (const { id, before, after } of changes) {
    const current = storedDocument(db, userId, id) as Record<string, unknown> | undefined;
    if (!current) continue;
    const made = after as Record<string, unknown>;
    if (before === null) {
      if (current._deleted === true) continue;
      // A card the AI drafted for it since is no one's edit.
      const edited = withoutDraft(current);
      if (fieldsOf(made, edited).every((field) => same(edited[field], made[field]))) deleteDocument(db, userId, id);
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
  // Last, as a connection comes back only once both its notes have.
  for (const change of changes) if (deletedBy(change)) keepNoteConnections(db, userId, change.id);
  return { kept };
}

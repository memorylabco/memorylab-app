/**
 * A call to a storage function by its name; a resent call keeps its id and the time it was first sent. `kept` marks a
 * write an out-of-date page couldn't save, sent again by the page its reload opened.
 */
export type Call = { id: string; name: string; args: unknown[]; sentAt: number; kept?: boolean };

export type Reply = { id: string; ok: true; result: unknown } | { id: string; ok: false; error: string };

/**
 * What only the storage harness sends, to stand in for what a test can't make a browser do. `crash:n` ends the worker,
 * as a browser that is killed does, at its nth change to a file from now.
 */
export type TestAction = `crash:${number}` | 'status' | 'stall' | 'mute' | 'freeze' | 'thaw' | 'age' | 'deafen' | 'hear' | 'holdFiles' | 'refuseFiles' | 'slowDisk' | 'loseCompiling';

export type SyncSettings = {
  contentApiUrl: string;
  everyMs?: number;
  /** How long a sign-out or an account deletion waits for a request already sent before giving up on it. */
  lastRequestWaitMs?: number;
  /** How long a request goes without an answer, or more of one, before sync gives up on it. */
  requestWaitMs?: number;
  /** How long syncing fails, while the browser is online, before v2 says it can't sync. */
  failingAfterMs?: number;
};

export type ToWorker =
  | { kind: 'start'; name: string; visible: boolean; sync?: SyncSettings }
  | { kind: 'call'; call: Call }
  | { kind: 'visibility'; visible: boolean }
  | { kind: 'account'; userId: string | null }
  | ({ kind: 'token'; id: string } & ({ token: string } | { error: string }))
  | { kind: 'sync' }
  // The browser may be about to leave the page.
  | { kind: 'leaving' }
  // The browser went offline or came back.
  | { kind: 'connection' }
  | { kind: 'test'; id: string; action: TestAction };

export type ToPage =
  | ({ kind: 'reply' } & Reply)
  | { kind: 'changed' }
  // A tab removed this browser's copy of the account.
  | { kind: 'removed'; userId: string }
  | { kind: 'state'; holder: boolean; lasting?: boolean }
  // A later release changed the database, so this tab no longer opens it.
  | { kind: 'outOfDate' }
  // Whether the database's own code could be fetched, once it couldn't.
  | { kind: 'databaseCode'; fetched: boolean }
  | { kind: 'token'; id: string; refresh: boolean }
  | { kind: 'test'; id: string; result: unknown };

/** What the workers of a database's tabs say to each other. */
export type Broadcast =
  | { type: 'request'; from: string; call: Call }
  | ({ type: 'reply'; to: string } & Reply)
  | { type: 'ready' }
  | { type: 'hidden' }
  | { type: 'changed' }
  // For the holder: a tab's connection came back.
  | { type: 'sync' }
  | { type: 'removed'; userId: string };

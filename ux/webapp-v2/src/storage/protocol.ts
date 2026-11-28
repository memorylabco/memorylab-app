/** A call to a storage function by its name; a resent call keeps its id and the time it was first sent. */
export type Call = { id: string; name: string; args: unknown[]; sentAt: number };

export type Reply = { id: string; ok: true; result: unknown } | { id: string; ok: false; error: string };

/** What only the storage harness sends, to stand in for what a test can't make a browser do. */
export type TestAction = 'status' | 'stall' | 'mute' | 'freeze' | 'thaw' | 'age';

export type ToWorker =
  | { kind: 'start'; name: string; visible: boolean }
  | { kind: 'call'; call: Call }
  | { kind: 'visibility'; visible: boolean }
  | { kind: 'test'; id: string; action: TestAction };

export type ToPage =
  | ({ kind: 'reply' } & Reply)
  | { kind: 'changed' }
  | { kind: 'state'; holder: boolean; lasting?: boolean }
  | { kind: 'test'; id: string; result: unknown };

/** What the workers of a database's tabs say to each other. */
export type Broadcast =
  | { type: 'request'; from: string; call: Call }
  | ({ type: 'reply'; to: string } & Reply)
  | { type: 'ready' }
  | { type: 'hidden' }
  | { type: 'changed' };

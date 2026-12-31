/** The notes per session of All due, as `revisionNotesCount` stores it. */
export const noSessionLimit = 0;

const defaultSessionLimit = 10;

/** The notes per session, read from the settings document. Zero or less is `noSessionLimit`. */
export function sessionLimitOf(settings?: Record<string, unknown> | null): number {
  const limit = settings?.revisionNotesCount;
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return defaultSessionLimit;
  return limit > 0 ? limit : noSessionLimit;
}

export function sessionSize(available: number, sessionLimit: number) {
  return sessionLimit === noSessionLimit ? available : Math.min(available, sessionLimit);
}

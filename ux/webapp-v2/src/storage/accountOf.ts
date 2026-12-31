/** The account a storage write is for: every write takes its user's id first, or a document carrying it. */
export function accountOf(args: unknown[]): string | undefined {
  const [first] = args;
  if (typeof first === 'string') return first;
  const userId = (first as { userId?: unknown } | null | undefined)?.userId;
  return typeof userId === 'string' ? userId : undefined;
}

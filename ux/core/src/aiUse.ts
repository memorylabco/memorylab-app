/** Whether AI may read the person's notes, from their settings document: not once they said no. Someone never asked counts as allowed. */
export function mayUseAi(settings?: Record<string, unknown> | null): boolean {
  return settings?.useAi !== false;
}

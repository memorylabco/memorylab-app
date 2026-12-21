export type AiMode = 'autopilot' | 'copilot';

/**
 * Whether the AI picks a new note's deck and adds its tags by itself (Autopilot) or asks first (Copilot), read from
 * the settings document. Anything but `"autopilot"` reads as Copilot, as the content API reads it.
 */
export function aiModeOf(settings?: Record<string, unknown> | null): AiMode {
  return settings?.aiMode === 'autopilot' ? 'autopilot' : 'copilot';
}

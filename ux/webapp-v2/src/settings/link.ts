/** The history state a link to Settings gives it, so closing Settings goes back to the screen behind it. */
export const openedOverApp = { settingsOverApp: true };

export const isOpenedOverApp = (state: unknown) =>
  typeof state === 'object' && state !== null && (state as Record<string, unknown>).settingsOverApp === true;

import { matchPath, useLocation, type Location } from 'react-router';

export const settingsPath = '/settings';

/** What the history entry of an open Settings keeps of the screen's own entry, beneath it. */
type OverScreen = { screen: Pick<Location, 'key' | 'state'> };

const screenBeneath = ({ mask, state }: Location) => (mask ? (state as Partial<OverScreen> | null)?.screen : undefined);

/** Whether Settings is open: at its own address, or over a screen, whose address it then masks with its own. */
export function useSettingsOpen() {
  const { mask, pathname } = useLocation();
  // Matched as its route is, which also takes `/settings/` and `/Settings`.
  return matchPath(settingsPath, (mask ?? { pathname }).pathname) !== null;
}

/** Whether Settings was opened over a screen, which going back then returns to. */
export const useOpenedOverScreen = () => screenBeneath(useLocation()) !== undefined;

/** The location of the screen on show, the same while Settings is open over it. */
export function useScreenLocation(): Location {
  const location = useLocation();
  return { ...location, ...screenBeneath(location) };
}

/** The state of a visit that opens a note or page again even where it's on show, so it takes up what is unsaved of it. */
export const openAgain = { openAgain: true };

export const isOpenAgain = (state: unknown) => (state as Partial<typeof openAgain> | null)?.openAgain === true;

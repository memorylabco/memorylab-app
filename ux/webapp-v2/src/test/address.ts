import type { Location } from 'react-router';

/** The path and search in the address bar, which are Settings' own while it is open over a screen. */
export function addressOf(location: Location) {
  const { pathname, search } = location.mask ?? location;
  return pathname + search;
}

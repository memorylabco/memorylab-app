import { Link, type LinkProps } from 'react-router';

import { settingsPath, useScreenLocation, useSettingsOpen } from '../frame/screenLocation';

/** Opens Settings over the screen it's on. A plain link to `/settings` would open it over Home. */
export function SettingsLink(props: Omit<LinkProps, 'to' | 'mask' | 'state' | 'replace'>) {
  const { pathname, search, hash, key, state } = useScreenLocation();
  // To its own address, a link replaces the entry unless told not to.
  return <Link {...props} to={{ pathname, search, hash }} mask={settingsPath} state={{ screen: { key, state } }} replace={useSettingsOpen()} />;
}

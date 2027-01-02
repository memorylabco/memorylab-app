import { useLocation, useNavigate } from 'react-router';

import { settingsPath } from '../frame/screenLocation';

export const settingsTabs = ['profile', 'revision', 'ai', 'capture'] as const;
export type SettingsTab = (typeof settingsTabs)[number];

/** Settings' address at a tab, and at Profile, which it opens on, without one. */
const settingsAt = (tab: SettingsTab) => (tab === 'profile' ? settingsPath : `${settingsPath}?tab=${tab}`);

/** The tab Settings' address names. Choosing one changes that address in place, so Back still closes Settings. */
export function useSettingsTab() {
  const { mask, state, ...screen } = useLocation();
  const navigate = useNavigate();
  const named = new URLSearchParams((mask ?? screen).search).get('tab');
  const tab = settingsTabs.find((each) => each === named) ?? 'profile';
  const choose = (next: SettingsTab) => {
    const { pathname, search, hash } = screen;
    const inPlace = { replace: true, flushSync: true, state };
    void (mask ? navigate({ pathname, search, hash }, { ...inPlace, mask: settingsAt(next) }) : navigate(settingsAt(next), inPlace));
  };
  return [tab, choose] as const;
}

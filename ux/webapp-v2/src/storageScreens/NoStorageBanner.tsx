import { Outlet } from 'react-router';

import { useStorageState } from '../storage/StorageProvider';
import './StorageScreens.css';

/** Shows every screen, under a warning where the browser keeps no lasting storage. */
export function NoStorageBanner() {
  const { lasting } = useStorageState();
  return (
    <>
      <Outlet />
      {lasting === false && (
        <div role="alert" className="ml-no-storage">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3l10 18H2z" />
            <path d="M12 10v5M12 18h.01" />
          </svg>
          <span className="ml-no-storage-text">
            <strong>This browser isn’t keeping your notes, so Memory Lab may not work properly.</strong>
            <span>Use Chrome, Edge, Safari or Firefox in a normal window, not a private one, with site data allowed for memorylab.co.</span>
          </span>
        </div>
      )}
    </>
  );
}

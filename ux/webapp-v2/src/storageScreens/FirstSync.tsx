import { useEffect, useState } from 'react';
import { Outlet } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { AuthLayout } from '../auth/SignInParts';
import { OfflineIcon } from '../components/icons';
import { useOnline } from '../frame/frameData';
import { useScreenTitle } from '../frame/screenTitle';
import { useQuery } from '../storage/StorageProvider';
import { SignOutButton } from './SignOut';
import './StorageScreens.css';

/** Opens the signed-in screens only once the account's first sync in this browser has finished. */
export function FirstSync() {
  const { user } = useAuth();
  // Keyed so another account signed in over this one starts from its own status, not this one's.
  return <FirstSyncOf key={user?.id ?? ''} userId={user?.id ?? ''} email={user?.email ?? null} />;
}

function FirstSyncOf({ userId, email }: { userId: string; email: string | null }) {
  const status = useQuery('syncStatus', userId);
  const finished = status.data?.finished === true;
  // Signing out deletes the account's copy just before it signs out, which must not bring this screen back.
  const [opened, setOpened] = useState(finished);

  useEffect(() => {
    if (finished) setOpened(true);
  }, [finished]);

  // Where storage can't be read, as in a browser that keeps none, nothing can arrive to wait for.
  if (opened || finished || (status.error && !status.data)) return <Outlet />;
  if (!status.data) return null;
  return <FirstSyncScreen received={status.data.received} email={email} />;
}

function FirstSyncScreen({ received, email }: { received: number; email: string | null }) {
  const online = useOnline();
  const heading = online ? 'Getting your notes' : 'Waiting for a connection';
  useScreenTitle(heading);
  return (
    <AuthLayout footer={false}>
      <div className="ml-first-sync">
        <h1 className="ml-first-sync-heading">{heading}</h1>
        <div role="status" className="ml-first-sync-count">
          <span className="ml-first-sync-number">{received.toLocaleString('en')}</span>{' '}
          <span>{received === 1 ? 'item' : 'items'} so far</span>
        </div>
        <p>
          {online
            ? 'This happens once in each browser. Memory Lab opens once everything has arrived, so keep this tab open.'
            : 'The rest download when you’re back online. Memory Lab opens once everything has arrived.'}
        </p>
        {!online && (
          <span className="ml-first-sync-offline">
            <OfflineIcon size={14} />
            Offline
          </span>
        )}
        <div className="ml-first-sync-account">
          {email && <span>Signed in as {email}.</span>}
          {/* Notes v1 left in this browser are offered only after this screen. */}
          <SignOutButton look="link" deletes="the notes downloaded so far" />
        </div>
      </div>
    </AuthLayout>
  );
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { AuthLayout } from '../auth/SignInParts';
import { Button } from '../components/Button';
import { useStorageState } from '../storage/StorageProvider';
import { releaseServed, reloadOnce } from './release';
import { typedText, watchTyping } from './typedText';
import './OutOfDate.css';

/** Why the page hasn't reloaded to the later release: it isn't there to load, or text on the page stands in the way. */
type Waiting = 'offline' | 'not-served' | 'text-kept' | 'text-lost';

const heading = 'Memory Lab was updated';

const lines: Record<Waiting, string> = {
  offline: 'Connect to the internet to open it. Your notes are safe on this device.',
  'not-served': 'The update hasn’t reached this page yet. Your notes are safe on this device. Try again in a few minutes.',
  'text-kept': 'Reload this page to go on. What you’ve written here is kept.',
  'text-lost': 'Reload this page to go on. Copy what you’ve typed outside a note or page first, as only those are kept.',
};

// Older browsers leave it in the page, where only a dialog covers it.
const showOnTop = (notice: HTMLElement | null) => notice?.showPopover?.();

/**
 * Shows the app, and reloads the page once a later release has changed the database, which this one can't open. Where
 * it can't reload yet, or would lose what someone has typed, it says so over the app instead.
 */
export function OutOfDate({ children }: { children: ReactNode }) {
  const { outOfDate, answered, unsentKept } = useStorageState();
  const [waiting, setWaiting] = useState<Waiting>();
  const [checking, setChecking] = useState(false);
  const kept = useRef(unsentKept);
  kept.current = unsentKept;

  useEffect(watchTyping, []);

  const underWay = useRef(false);
  const update = useCallback(async (asked: boolean) => {
    if (underWay.current) return;
    underWay.current = true;
    setChecking(true);
    const served = await releaseServed();
    underWay.current = false;
    setChecking(false);
    if (served !== 'other') return setWaiting(served === 'same' ? 'not-served' : 'offline');
    const text = kept.current ? typedText() : 'lost';
    if (text !== 'kept') return setWaiting(text === 'lost' ? 'text-lost' : 'text-kept');
    if (asked) window.location.reload();
    else if (!reloadOnce()) setWaiting('not-served');
  }, []);

  useEffect(() => {
    if (!outOfDate) return;
    const onOnline = () => void update(false);
    const onVisible = () => void (document.visibilityState === 'visible' && update(false));
    void update(false);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [outOfDate, update]);

  if (!outOfDate || !waiting) return children;

  const canReload = waiting === 'text-kept' || waiting === 'text-lost';
  const button = (
    <Button variant="primary" disabled={checking} onClick={() => (canReload ? window.location.reload() : void update(true))}>
      {canReload ? 'Reload' : 'Try again'}
    </Button>
  );
  // Nothing could be read, so the screens have nothing to show.
  if (!answered) {
    return (
      <AuthLayout footer={false}>
        <div className="ml-out-of-date-page">
          <h1>{heading}</h1>
          <p role="status">{lines[waiting]}</p>
          {button}
        </div>
      </AuthLayout>
    );
  }
  return (
    <>
      {children}
      {/* In the top layer and live, so an open dialog neither covers it nor hides it from a screen reader. */}
      <div ref={showOnTop} popover="manual" role="alert" aria-live="assertive" className="ml-out-of-date">
        <span className="ml-out-of-date-text">
          <strong>{heading}</strong>
          <span>{lines[waiting]}</span>
        </span>
        {button}
      </div>
    </>
  );
}

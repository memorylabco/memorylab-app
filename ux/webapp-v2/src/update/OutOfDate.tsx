import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { AuthLayout } from '../auth/SignInParts';
import { Button } from '../components/Button';
import { useStorage, useStorageState } from '../storage/StorageProvider';
import { releaseServed, reloadOnce } from './release';
import { onTypedText, savedText, typedText, watchTyping, type TypedText } from './typedText';
import './OutOfDate.css';

/** Whether the later release can be loaded, once the page has asked and hasn't reloaded to it by itself. */
type Release = 'offline' | 'not-served' | 'ready';

const beforeReload: Record<TypedText, string> = {
  kept: 'Reload this page to go on.',
  interrupted: 'Reload this page to go on. What you’ve written here is kept.',
  lost: 'Reload this page to go on. Anything typed outside a note or page and not saved will be lost, so copy it first.',
  'note-lost': 'This browser couldn’t keep what you’ve written. Copy it before you reload this page, or it will be lost.',
};

const waitingFor: Record<Exclude<Release, 'ready'>, string> = {
  offline: 'Connect to the internet to open it. Your notes are safe on this device.',
  'not-served': 'The update hasn’t reached this page yet. Your notes are safe on this device. Try again in a few minutes.',
};

const readingMs = 1000;

const losesText = (text: TypedText) => text === 'lost' || text === 'note-lost';

// Older browsers leave it in the page, where only a dialog covers it.
const showOnTop = (notice: HTMLElement | null) => notice?.showPopover?.();

/**
 * Shows the app, and reloads the page once a later release has changed the database, which this one can't open. Where
 * it can't reload yet, or would lose what someone has typed, it says so over the app instead.
 */
export function OutOfDate({ children }: { children: ReactNode }) {
  const storage = useStorage();
  const { outOfDate, answered, unsentKept, replayRefused } = useStorageState();
  const textNow = useCallback((): TypedText => (storage.state().unsentKept ? typedText() : 'note-lost'), [storage]);
  const text = useSyncExternalStore(onTypedText, textNow);
  const [release, setRelease] = useState<Release>();
  const [checking, setChecking] = useState(false);
  const underWay = useRef(false);

  useEffect(watchTyping, []);
  useEffect(() => storage.onSaved(savedText), [storage]);

  const update = useCallback(
    async (asked: boolean) => {
      if (underWay.current) return;
      underWay.current = true;
      setChecking(true);
      const served = await releaseServed();
      underWay.current = false;
      setChecking(false);
      if (served !== 'other') return setRelease(served === 'same' ? 'not-served' : 'offline');
      if (textNow() !== 'kept') return setRelease('ready');
      if (asked) window.location.reload();
      else if (!reloadOnce()) setRelease('not-served');
    },
    [textNow],
  );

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

  // Reload waits until a warning has been up long enough to read.
  const [readText, setReadText] = useState<TypedText>();
  useEffect(() => {
    const timer = setTimeout(() => setReadText(text), readingMs);
    return () => clearTimeout(timer);
  }, [text]);
  const reload = () => {
    const now = textNow();
    if (!losesText(now) || now === readText) window.location.reload();
  };

  const notice =
    outOfDate && release
      ? {
          heading: 'Memory Lab was updated',
          line: release === 'ready' ? beforeReload[text] : waitingFor[release],
          button: release === 'ready' ? { label: 'Reload', press: reload } : { label: 'Try again', press: () => void update(true) },
        }
      : replayRefused
        ? {
            heading: 'Something wasn’t saved',
            line: losesText(text)
              ? beforeReload[text]
              : 'Something you made before Memory Lab was updated couldn’t be saved. Reload this page to try again.',
            button: { label: 'Reload', press: reload },
          }
        : undefined;
  // Nothing has been read or typed, so the screens have nothing to show or lose.
  const covers = notice !== undefined && !answered && text === 'kept' && unsentKept;
  const unread = losesText(text) && readText !== text;
  const button = notice && (
    <Button variant="primary" disabled={checking || (notice.button.label === 'Reload' && unread)} onClick={notice.button.press}>
      {notice.button.label}
    </Button>
  );

  return (
    <>
      {/* Kept in place whatever shows, as taking it away would take the text typed in it. */}
      <div style={{ display: covers ? 'none' : 'contents' }}>{children}</div>
      {notice && covers && (
        <AuthLayout footer={false}>
          <div className="ml-out-of-date-page">
            <h1>{notice.heading}</h1>
            <p role="status">{notice.line}</p>
            {button}
          </div>
        </AuthLayout>
      )}
      {notice && !covers && (
        // In the top layer and live, so an open dialog neither covers it nor hides it from a screen reader.
        <div ref={showOnTop} popover="manual" role="alert" aria-live="assertive" className="ml-out-of-date">
          <span className="ml-out-of-date-text">
            <strong>{notice.heading}</strong>
            <span>{notice.line}</span>
          </span>
          {button}
        </div>
      )}
    </>
  );
}

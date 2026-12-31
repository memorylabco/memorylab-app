import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { AuthLayout } from '../auth/SignInParts';
import { Button } from '../components/Button';
import { useStorage, useStorageState } from '../storage/StorageProvider';
import { releaseServed, reloadOnce } from './release';
import { onTypedText, typedText, watchTyping, type TypedText } from './typedText';
import { useReplaced, watchFetches } from './unfetched';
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

// Where the storage worker or the database's code couldn't be fetched, and no other release is there to blame.
const unopened: typeof waitingFor = {
  offline: 'Connect to the internet, then try again. Your notes are safe on this device.',
  'not-served': 'Something it needs didn’t load. Your notes are safe on this device. Try again in a moment.',
};

const readingMs = 1000;

const losesText = (text: TypedText) => text === 'lost' || text === 'note-lost';

const isBlank = (screen: HTMLElement | null) => !screen?.textContent?.trim();

// Older browsers leave it in the page, where only a dialog covers it.
const showOnTop = (notice: HTMLElement | null) => notice?.showPopover?.();

/**
 * Shows the app, and reloads the page once a later release has changed the database, which this one can't open, or once
 * the code that opens it is gone and the page is blank. Where it can't reload yet, or would lose what someone has typed,
 * it says so over the app instead. With a screen to use, a reload for missing code is only offered.
 */
export function OutOfDate({ children }: { children: ReactNode }) {
  const storage = useStorage();
  const { outOfDate, unfetched, answered, unsentKept, replayRefused } = useStorageState();
  const replaced = useReplaced();
  const stuck = outOfDate || unfetched;
  const textNow = useCallback((): TypedText => (storage.state().unsentKept ? typedText() : 'note-lost'), [storage]);
  const text = useSyncExternalStore(onTypedText, textNow);
  const [release, setRelease] = useState<Release>();
  const [otherServed, setOtherServed] = useState(false);
  const [checking, setChecking] = useState(false);
  const underWay = useRef(false);
  const screen = useRef<HTMLDivElement>(null);
  const [blank, setBlank] = useState(true);

  useEffect(watchTyping, []);
  useEffect(watchFetches, []);
  useEffect(() => {
    if (!unfetched) return;
    const look = () => setBlank(isBlank(screen.current));
    const watcher = new MutationObserver(look);
    watcher.observe(screen.current!, { childList: true, subtree: true, characterData: true });
    look();
    return () => watcher.disconnect();
  }, [unfetched]);

  const update = useCallback(
    async (asked: boolean) => {
      if (underWay.current) return;
      underWay.current = true;
      setChecking(true);
      const served = await releaseServed();
      underWay.current = false;
      setChecking(false);
      setOtherServed(served === 'other');
      const { outOfDate, unfetched } = storage.state();
      // The same release can be loaded again when only its code was missed.
      const again = served === 'other' || (served === 'same' && unfetched && !outOfDate);
      if (!again) return setRelease(served === 'same' ? 'not-served' : 'offline');
      storage.keepForReload();
      const inUse = !asked && !outOfDate && !(unfetched && isBlank(screen.current));
      if (textNow() !== 'kept' || inUse) return setRelease('ready');
      if (asked) window.location.reload();
      else if (!reloadOnce()) setRelease('not-served');
    },
    [storage, textNow],
  );

  useEffect(() => {
    if (!stuck && !replaced) return;
    const onOnline = () => void update(false);
    const onVisible = () => void (document.visibilityState === 'visible' && update(false));
    void update(false);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [stuck, replaced, update]);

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

  const updated = outOfDate || replaced || otherServed;
  const notice =
    (stuck || replaced) && release
      ? {
          heading: updated ? 'Memory Lab was updated' : 'Memory Lab couldn’t open your notes',
          line: release === 'ready' ? beforeReload[text] : (updated ? waitingFor : unopened)[release],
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
  const covers = notice !== undefined && !answered && text === 'kept' && unsentKept && (outOfDate || blank);
  const unread = losesText(text) && readText !== text;
  const button = notice && (
    <Button variant="primary" disabled={checking || (notice.button.label === 'Reload' && unread)} onClick={notice.button.press}>
      {notice.button.label}
    </Button>
  );

  return (
    <>
      {/* Kept in place whatever shows, as taking it away would take the text typed in it. */}
      <div ref={screen} style={{ display: covers ? 'none' : 'contents' }}>{children}</div>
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

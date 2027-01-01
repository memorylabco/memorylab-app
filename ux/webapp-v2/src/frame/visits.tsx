import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import { Outlet, useNavigationType } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { useScreenLocation } from './screenLocation';

/** A visit to a screen, which going back returns to, with what the screen keeps for it by name. */
export type Visit = { id: string; kept: Map<string, unknown> };

const VisitContext = createContext<Visit | null>(null);

/** The visit under way, or null where none is kept. */
export const useVisit = () => useContext(VisitContext);

const newVisit = (id: string): Visit => ({ id, kept: new Map() });

/** Keeps each visit while an account is signed in, so going back returns to the screen as it was left, scrolled as far. */
export function KeepVisits() {
  // Another account can be signed in over this one, with no sign-out between them.
  return <VisitsOf key={useAuth().user?.id ?? ''} />;
}

function VisitsOf() {
  const { key, pathname, search } = useScreenLocation();
  const type = useNavigationType();
  const address = pathname + search;
  const [visits] = useState(() => new Map<string, Visit>());
  const [last, setLast] = useState(() => ({ key, address, visit: newVisit(key) }));
  let current = last;
  if (last.key !== key) {
    // Replacing the address, as a filter tab does, stays on the visit. A link to the address already open replaces it
    // with itself, and starts anew.
    const stays = type === 'REPLACE' && address !== last.address;
    const visit = stays ? last.visit : ((type === 'POP' && visits.get(key)) || newVisit(key));
    current = { key, address, visit };
    setLast(current);
  }
  const { visit } = current;
  useLayoutEffect(() => {
    visits.set(key, visit);
  }, [visits, key, visit]);
  useKeptScroll(visit);
  return (
    <VisitContext.Provider value={visit}>
      <Outlet />
    </VisitContext.Provider>
  );
}

/** State that going back to its visit restores. A new visit starts from `initial`, even to the screen already open. */
export function useVisitState<T>(name: string, initial: T): [T, (value: T) => void] {
  const visit = useVisit();
  const kept = () => (visit?.kept.has(name) ? (visit.kept.get(name) as T) : initial);
  const [last, setLast] = useState(() => ({ visit, value: kept() }));
  let current = last;
  if (last.visit !== visit) {
    current = { visit, value: kept() };
    setLast(current);
  }
  const set = useCallback(
    (value: T) => {
      visit?.kept.set(name, value);
      setLast({ visit, value });
    },
    [visit, name],
  );
  return [current.value, set];
}

const scroll = 'scroll';
// A list is read again after going back, and should have been drawn well before this.
const giveUpMs = 10_000;
const personActs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** Scrolls to where the visit was left, once the page is long enough, and a new one to the top. */
function useKeptScroll({ kept }: Visit) {
  useLayoutEffect(() => {
    // The browser would scroll the screen being left, before the one gone back to is drawn.
    const manual = () => (history.scrollRestoration = 'manual');
    // Nothing is kept here across a reload, where the browser can still try.
    const auto = () => (history.scrollRestoration = 'auto');
    manual();
    window.addEventListener('pagehide', auto);
    window.addEventListener('pageshow', manual);
    return () => {
      auto();
      window.removeEventListener('pagehide', auto);
      window.removeEventListener('pageshow', manual);
    };
  }, []);

  useLayoutEffect(() => {
    const top = (kept.get(scroll) as number | undefined) ?? 0;
    const record = () => kept.set(scroll, window.scrollY);
    const reach = () => {
      if (Math.abs(window.scrollY - top) >= 1) window.scrollTo(0, top);
      return Math.abs(window.scrollY - top) < 1;
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    // Without this, scrolling there while the page is still short would be kept as the visit's place.
    const settle = () => {
      grown?.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      for (const event of personActs) window.removeEventListener(event, settle, true);
      window.addEventListener('scroll', record, { passive: true });
    };
    const grown = reach()
      ? undefined
      : new ResizeObserver(() => {
          if (!reach() || frame) return;
          // A long table measures its rows once they're drawn there, which can move the page a little.
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
              reach();
              settle();
            });
          });
        });
    if (grown) {
      timer = setTimeout(settle, giveUpMs);
      for (const event of personActs) window.addEventListener(event, settle, { capture: true, passive: true });
      grown.observe(document.body);
    } else settle();

    return () => {
      settle();
      window.removeEventListener('scroll', record);
    };
  }, [kept]);
}

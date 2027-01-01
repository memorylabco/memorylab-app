import { sessionSize } from '@memorylab/core';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { useScreenLocation } from '../frame/screenLocation';
import { useQuery } from '../storage/StorageProvider';
import { deckRows, minutesFor, notes, type DeckRow } from './revision';
import { useRevisionSettings } from './useRevisionSettings';
import { useToday } from './useToday';
import './Revision.css';

/** Starts every session but one of given notes. `?deck=<id>` opens it with only that deck ticked. */
export function RevisionPicker() {
  const userId = useAuth().user!.id;
  const navigate = useNavigate();
  const location = useScreenLocation();
  const [params] = useSearchParams();
  const { today } = useToday();
  const dueQuery = useQuery('notesDueToday', userId, today);
  const decksQuery = useQuery('decks', userId);
  const topicsQuery = useQuery('topics', userId);
  const { settings, error: settingsError } = useRevisionSettings(userId);
  const failed = Boolean(dueQuery.error || decksQuery.error || topicsQuery.error || settingsError);
  const [due, decks, topics] = [dueQuery.data, decksQuery.data, topicsQuery.data];
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);

  const loaded = due && decks && topics && settings;
  const rows: DeckRow[] = loaded ? deckRows(decks, topics, due) : [];
  const dueRows = rows.filter((row) => row.due > 0);
  const only = params.get('deck');
  const picked = chosen ?? new Set(dueRows.filter((row) => !only || row.key === only).map((row) => row.key));
  const available = dueRows.filter((row) => picked.has(row.key)).reduce((sum, row) => sum + row.due, 0);
  const count = settings ? sessionSize(available, settings.sessionLimit) : 0;
  const allDue = dueRows.reduce((sum, row) => sum + row.due, 0);
  const everything = dueRows.length > 0 && dueRows.every((row) => picked.has(row.key));

  const toggle = (key: string) => {
    const next = new Set(picked);
    if (!next.delete(key)) next.add(key);
    setChosen(next);
  };

  // A page opened at the picker, or sent to it in place of a session, has nothing in the app to go back to.
  const closesTo = (location.state as { closesTo?: string } | null)?.closesTo;
  const close = () => {
    if (closesTo) navigate(closesTo, { replace: true });
    else if (location.key === 'default') navigate('/');
    else navigate(-1);
  };

  const start = () => {
    if (count === 0) return;
    const keys = dueRows.filter((row) => picked.has(row.key)).map((row) => row.key);
    navigate(`/revision/session?decks=${keys.map(encodeURIComponent).join(',')}`);
  };
  const startRef = useRef(start);
  startRef.current = start;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.repeat || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('button, a, textarea')) return;
      event.preventDefault();
      startRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (failed) {
    return (
      <Dialog
        open
        onOpenChange={(open) => !open && close()}
        title="Start revision"
        footer={<Button onClick={close}>Close</Button>}
      >
        <p role="alert" className="picker-failed">
          Your notes couldn’t be read, so revision can’t start. Reload the page to try again.
        </p>
      </Dialog>
    );
  }
  if (!loaded) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title="Start revision"
      description="Choose the decks to revise in this session."
      scrollsBody
      footer={
        <div className="picker-footer">
          <output className="picker-summary">
            <span className="picker-count">{count < available ? `${count} of ${notes(available)}` : notes(count)}</span>
            <span className="picker-minutes">
              {count === 0 ? (allDue === 0 ? 'Nothing is due right now' : 'Pick at least one deck') : `About ${minutesFor(count)} min`}
            </span>
            {count < available && <span className="picker-minutes">The rest wait for your next session.</span>}
          </output>
          <span className="picker-actions">
            <Button onClick={close}>Cancel</Button>
            <Button variant="accent" disabled={count === 0} onClick={start}>
              Start
              <kbd className="picker-kbd">↵</kbd>
            </Button>
          </span>
        </div>
      }
    >
      <fieldset className="picker-decks">
        <legend className="ml-visually-hidden">Decks</legend>
        <label className="picker-row picker-everything">
          <input
            type="checkbox"
            aria-label="Everything due"
            checked={everything}
            disabled={dueRows.length === 0}
            onChange={() => setChosen(everything ? new Set() : new Set(dueRows.map((row) => row.key)))}
          />
          <span className="picker-row-title">Everything due</span>
          <span className="picker-row-note">{notes(allDue)}</span>
        </label>
        {rows.map((row) => {
          const on = row.due > 0 && picked.has(row.key);
          return (
            <label key={row.key} className="picker-row" data-picked={on || undefined} data-idle={row.due === 0 || undefined}>
              <input
                type="checkbox"
                aria-label={row.title}
                checked={on}
                disabled={row.due === 0}
                onChange={() => toggle(row.key)}
              />
              <span className="picker-swatch" style={row.color ? { background: row.color } : undefined} />
              <span className="picker-row-text">
                <span className="picker-row-title">{row.title}</span>
                {row.topic && <span className="picker-row-note">{row.topic}</span>}
              </span>
              {row.due > 0 ? <span className="picker-due">{row.due} due</span> : <span className="picker-row-note">Nothing due</span>}
            </label>
          );
        })}
      </fieldset>
    </Dialog>
  );
}

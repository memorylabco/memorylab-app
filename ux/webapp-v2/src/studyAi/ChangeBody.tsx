import type { OperationAction } from '@memorylab/agent';
import { textEdits, type Edit } from '@memorylab/agent/textEdits';
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { Formatted } from '../revision/Formatted';
import { useQuery } from '../storage/StorageProvider';
import './ChangeBody.css';

type Listed = { title: string; deckTitle?: string; stays?: boolean };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Part of a change, cut short with a button that shows all of it. `cut` says the closed `children` leave text out. */
function Long({ label, tone, cut = false, children }: { label: string; tone?: 'old'; cut?: boolean; children: (open: boolean) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const [tall, setTall] = useState(false);
  const title = useId();
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => {
      if (!element.dataset.open) setTall(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [children]);

  return (
    <div role="group" aria-labelledby={title} className="study-ai-part" data-tone={tone}>
      <span id={title} className="study-ai-part-label">
        {label}
      </span>
      <div ref={box} className="study-ai-part-text" data-open={open || undefined} data-tall={(tall && !open) || undefined}>
        {children(open)}
      </div>
      {(tall || cut) && (
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show all'}
        </Button>
      )}
    </div>
  );
}

function NoteText({ label, tone, markdown }: { label: string; tone?: 'old'; markdown: string }) {
  if (!markdown.trim()) return null;
  return (
    <Long label={label} tone={tone}>
      {() => <Formatted markdown={markdown} className="study-ai-part-note" addresses />}
    </Long>
  );
}

const AROUND = 60;

/** Unchanged text cut to the words beside a change, or null when it is short enough to show whole. */
function around(edits: Edit[], at: number): { start: string; end: string } | null {
  const { text } = edits[at]!;
  const start = at === 0 ? '' : text.slice(0, AROUND).replace(/\S*$/, '');
  const end = at === edits.length - 1 ? '' : text.slice(-AROUND).replace(/^\S*/, '');
  return text.length > AROUND * 3 ? { start, end } : null;
}

// A line break added or removed on its own would otherwise show nothing.
const visible = (value: string) => (/^\s*\n\s*$/.test(value) ? `↵${value}` : value);

function Edits({ edits }: { edits: Edit[] }) {
  return (
    <Long label="Changes to its text" cut={edits.some((edit, at) => edit.kind === 'same' && around(edits, at) !== null)}>
      {(open) => (
        <div className="study-ai-part-edits">
          {edits.map((edit, at) => {
            if (edit.kind === 'removed') return <del key={at}>{visible(edit.text)}</del>;
            if (edit.kind === 'added') return <ins key={at}>{visible(edit.text)}</ins>;
            const cut = open ? null : around(edits, at);
            return (
              <span key={at}>
                {cut ? (
                  <>
                    {cut.start}
                    <span className="study-ai-part-cut">…</span>
                    {cut.end}
                  </>
                ) : (
                  edit.text
                )}
              </span>
            );
          })}
        </div>
      )}
    </Long>
  );
}

/** What new text does to a note: the words it changes, or both texts when it changes most of them. */
function Rewrite({ action }: { action: OperationAction }) {
  const { user } = useAuth();
  // The note as it is now, which can have been edited since Study AI proposed the change.
  const { data: note } = useQuery('getDocument', user?.id ?? '', text(action.payload?.id));
  const before = note ? text(note.content) : text(action.before?.content);
  const after = text(action.payload?.content);
  const edits = useMemo(() => (before.trim() ? textEdits(before, after) : null), [before, after]);
  if (edits) return <Edits edits={edits} />;
  return (
    <>
      <NoteText label="New text" markdown={after} />
      <NoteText label="Text it replaces" tone="old" markdown={before} />
    </>
  );
}

function Deleted({ action }: { action: OperationAction }) {
  const { user } = useAuth();
  const { data: note } = useQuery('getDocument', user?.id ?? '', text(action.payload?.id));
  return <NoteText label="Text it deletes" tone="old" markdown={note ? text(note.content) : text(action.before?.content)} />;
}

function Notes({ label, action }: { label: string; action: OperationAction }) {
  return (
    <Long label={label}>
      {() => (
        <ul aria-label={label} className="study-ai-part-notes">
          {(action.payload!.list as Listed[]).map(({ title, deckTitle, stays }, at) => (
            <li key={at}>
              <strong>{title || 'Untitled'}</strong>
              {deckTitle !== undefined ? (stays ? ` already in ${deckTitle}` : ` from ${deckTitle}`) : stays && ' stays as it is'}
            </li>
          ))}
        </ul>
      )}
    </Long>
  );
}

/** Everything a change does that its line doesn't say, for the user to read before they apply it. */
export function ChangeBody({ action }: { action: OperationAction }) {
  const { payload = {} } = action;
  switch (action.type) {
    case 'create_note':
      return <NoteText label="Text" markdown={text(payload.content)} />;
    case 'update_note':
      return payload.content === undefined ? null : <Rewrite action={action} />;
    case 'delete_note':
      return <Deleted action={action} />;
    case 'move_note':
      return payload.list ? <Notes label="Notes to move" action={action} /> : null;
    case 'bulk_update_notes':
      return payload.list ? <Notes label="Notes to change" action={action} /> : null;
    default:
      return null;
  }
}

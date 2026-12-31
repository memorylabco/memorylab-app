import type { OperationAction } from '@memorylab/agent';
import { changeParts, isCut, wordsShown } from '@memorylab/agent/changeParts';
import type { Edit } from '@memorylab/agent/textEdits';
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { Formatted } from '../revision/Formatted';
import { useQuery } from '../storage/StorageProvider';
import './ChangeBody.css';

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

function Edits({ label, edits }: { label: string; edits: Edit[] }) {
  return (
    <Long label={label} cut={isCut(edits)}>
      {(open) => (
        <div className="study-ai-part-edits">
          {wordsShown(edits, open).map(({ kind, text }, at) => {
            if (kind === 'removed') return <del key={at}>{text}</del>;
            if (kind === 'added') return <ins key={at}>{text}</ins>;
            return (
              <span key={at} className={kind === 'cut' ? 'study-ai-part-cut' : undefined}>
                {text}
              </span>
            );
          })}
        </div>
      )}
    </Long>
  );
}

function Notes({ label, notes }: { label: string; notes: { title: string; rest: string }[] }) {
  return (
    <Long label={label}>
      {() => (
        <ul aria-label={label} className="study-ai-part-notes">
          {notes.map(({ title, rest }, at) => (
            <li key={at}>
              <strong>{title}</strong>
              {rest}
            </li>
          ))}
        </ul>
      )}
    </Long>
  );
}

/** Everything a change does that its line doesn't say, for the user to read before they apply it. */
export function ChangeBody({ action }: { action: OperationAction }) {
  const { user } = useAuth();
  // The note as it is now, which can have been edited since Study AI proposed the change.
  const { data: note } = useQuery('getDocument', user?.id ?? '', text(action.payload?.id));
  const parts = useMemo(() => changeParts(action, note), [action, note]);
  return parts.map((part) => {
    if (part.kind === 'edits') return <Edits key={part.label} label={part.label} edits={part.edits} />;
    if (part.kind === 'notes') return <Notes key={part.label} label={part.label} notes={part.notes} />;
    return <NoteText key={part.label} label={part.label} tone={part.old && 'old'} markdown={part.markdown} />;
  });
}

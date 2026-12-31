import type { InterruptPayload, Message, OperationAction, OperationDecision, OperationPlan } from '@memorylab/agent';
import { changeLines, changeText, type ChangeIcon } from '@memorylab/agent/changeLines';
import { useId, useLayoutEffect, useRef, useState } from 'react';

import { Button } from '../components/Button';
import { CheckIcon } from '../components/icons';
import { useUnsavedText } from '../update/typedText';
import { ChangeBody } from './ChangeBody';
import type { UndoState } from './useStudyAi';

type Review = Extract<InterruptPayload, { type: 'operation-review' }>;
type Result = Extract<Message, { role: 'operation-result' }>;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function Icon({ icon }: { icon: ChangeIcon }) {
  const paths: Record<ChangeIcon, string[]> = {
    add: ['M12 5v14M5 12h14'],
    edit: ['M4 20h4L19 9l-4-4L4 16z'],
    move: ['M5 12h14M13 6l6 6-6 6'],
    tag: ['M9 4 7 20M17 4l-2 16M4 9h16M3 15h16'],
    archive: ['M4 5h16v4H4z', 'M6 9v10h12V9', 'M10 13h4'],
    delete: ['M5 7h14', 'M9 7V4h6v3', 'M7 7l1 13h8l1-13'],
  };
  return (
    <span className="study-ai-change-icon" data-icon={icon}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {paths[icon].map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </span>
  );
}

function Line({ action, withNotes = true }: { action: OperationAction; withNotes?: boolean }) {
  const line = changeLines[action.type]?.(action);
  if (!line) return <span>{action.label}</span>;
  const detail = withNotes || !action.payload?.list ? line.detail : undefined;
  return (
    <span className="study-ai-change-text">
      <span>
        {line.lead}
        <strong>{line.name}</strong>
        {line.tail}
      </span>
      {detail && <span className="study-ai-change-detail">{detail}</span>}
    </span>
  );
}

function Change({ action }: { action: OperationAction }) {
  return (
    <li className="study-ai-change">
      <Icon icon={changeLines[action.type]?.(action).icon ?? 'edit'} />
      <Line action={action} />
    </li>
  );
}

type Draft = { title: string; content: string };

const proposed = ({ payload = {} }: OperationAction): Draft => ({
  title: String(payload.title ?? payload.noteTitle ?? ''),
  content: String(payload.content ?? ''),
});

const editable = ({ type, payload = {} }: OperationAction) => ({
  title: type === 'create_note' || (type === 'update_note' && (payload.title !== undefined || payload.content !== undefined)),
  content: type === 'create_note' || (type === 'update_note' && payload.content !== undefined),
});

/** The change with the user's edits, which leave a note's title alone unless the change or the user renames it. */
function edited(action: OperationAction, draft: Draft | undefined): OperationAction {
  if (!draft) return action;
  if (action.type === 'create_note') return { ...action, label: draft.title, payload: { ...action.payload, ...draft } };
  const renames = action.payload?.title !== undefined || draft.title !== proposed(action).title;
  return {
    ...action,
    payload: {
      ...action.payload,
      ...(renames ? { title: draft.title } : {}),
      ...(editable(action).content ? { content: draft.content } : {}),
    },
  };
}

// About as many lines as the text takes in the card, within reason.
const rowsFor = (content: string) => Math.min(14, Math.max(4, content.split('\n').reduce((rows, line) => rows + 1 + Math.floor(line.length / 42), 0)));

function Fields({ action, draft, disabled, onChange }: { action: OperationAction; draft: Draft; disabled: boolean; onChange: (draft: Draft) => void }) {
  return (
    <span className="study-ai-change-edit">
      <input
        aria-label="Title"
        className="study-ai-answer"
        value={draft.title}
        disabled={disabled}
        onChange={(event) => onChange({ ...draft, title: event.target.value })}
      />
      {editable(action).content && (
        <textarea
          aria-label="Text"
          className="study-ai-answer study-ai-change-content"
          rows={rowsFor(proposed(action).content)}
          value={draft.content}
          disabled={disabled}
          onChange={(event) => onChange({ ...draft, content: event.target.value })}
        />
      )}
    </span>
  );
}

/** The changes the agent proposed in one turn, to apply, edit or cancel together. */
export function ProposedChanges({ review, disabled, onAnswer }: { review: Review; disabled: boolean; onAnswer: (value: OperationDecision) => void }) {
  // A review from before the turn's reviews were sent together shows only itself.
  const plans: OperationPlan[] = review.plans ? review.plans.slice(review.index) : [review.value];
  const [editing, setEditing] = useState(false);
  const [ticked, setTicked] = useState(() => plans.map(() => true));
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [sent, setSent] = useState(false);
  useUnsavedText(!sent && Object.keys(drafts).length > 0);
  const title = useId();
  const list = useRef<HTMLUListElement>(null);
  // Not as a field shows, or ticking a change again would take the focus from its box.
  useLayoutEffect(() => {
    if (editing) list.current?.querySelector<HTMLElement>('.study-ai-answer')?.focus();
  }, [editing]);
  const chosen = ticked.filter(Boolean).length;
  const off = disabled || sent;

  const decide = (apply: boolean): OperationDecision[] =>
    plans.map((plan, i) => {
      if (!apply || !ticked[i]) return { approvedActions: [] };
      return { approvedActions: plan.actions.map((action) => edited(action, drafts[i])) };
    });
  const send = (apply: boolean) => {
    if (off) return;
    setSent(true);
    const [first, ...later] = decide(apply);
    onAnswer({ ...first!, ...(review.plans ? { later } : {}) });
  };

  return (
    <>
      <p className="study-ai-changes-lead">Here’s what I’ll change. Nothing happens until you apply it.</p>
      <div role="group" aria-labelledby={title} className="study-ai-changes" data-state="pending">
        <span id={title} className="study-ai-changes-title">
          {count(plans.length, 'change')} to review
        </span>
        <ul ref={list} className="study-ai-change-list">
          {plans.map((plan, i) => {
            const action = plan.actions[0];
            if (!action) return null;
            const fields = editing && ticked[i] && editable(action).title;
            return (
              <li key={i} className="study-ai-change study-ai-change-review" data-off={!ticked[i] || undefined}>
                {editing ? (
                  <input
                    type="checkbox"
                    className="study-ai-change-tick"
                    aria-label={changeText(action)}
                    checked={ticked[i]}
                    disabled={off}
                    onChange={(event) => setTicked((before) => before.map((value, j) => (j === i ? event.target.checked : value)))}
                  />
                ) : (
                  <Icon icon={changeLines[action.type]?.(action).icon ?? 'edit'} />
                )}
                <Line action={edited(action, drafts[i])} withNotes={false} />
                {fields ? (
                  <Fields
                    action={action}
                    draft={drafts[i] ?? proposed(action)}
                    disabled={off}
                    onChange={(draft) => setDrafts((before) => ({ ...before, [i]: draft }))}
                  />
                ) : (
                  ticked[i] && <ChangeBody action={action} />
                )}
              </li>
            );
          })}
        </ul>
        <div className="study-ai-changes-actions">
          <Button variant="primary" disabled={off || chosen === 0} onClick={() => send(true)}>
            Apply {count(chosen, 'change')}
          </Button>
          {!editing && (
            <Button disabled={off} onClick={() => setEditing(true)}>
              Edit
            </Button>
          )}
          <Button variant="ghost" disabled={off} onClick={() => send(false)}>
            Cancel
          </Button>
        </div>
      </div>
    </>
  );
}

function UndoIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.3-5.7" />
      <path d="M4 4v4h4" />
    </svg>
  );
}

/** What became of one turn's reviewed changes, with Undo while this page holds what they replaced. */
export function ReviewedChanges({ results, undo, onUndo }: { results: Result[]; undo: UndoState | undefined; onUndo: () => void }) {
  const title = useId();
  const failed = results.some((result) => result.failed);
  const applied = results.filter((result) => result.approved && !result.unchanged && !failed);
  const unmade = results.filter((result) => result.approved && result.unchanged).length;
  const undone = undo?.status === 'undone';

  let heading = `${count(applied.length, 'change')} applied`;
  let state = 'applied';
  if (failed || (applied.length === 0 && unmade > 0)) [heading, state] = ['Changes not applied', 'failed'];
  else if (applied.length === 0) [heading, state] = ['Changes cancelled', 'cancelled'];
  else if (undone) [heading, state] = ['Changes undone', 'undone'];

  return (
    <div role="group" aria-labelledby={title} className="study-ai-changes" data-state={state}>
      <span className="study-ai-changes-heading">
        {state === 'applied' && (
          <span className="study-ai-changes-done">
            <CheckIcon size={13} />
          </span>
        )}
        <span id={title} className="study-ai-changes-title">
          {heading}
        </span>
      </span>
      {failed && <p className="study-ai-changes-note">Study AI couldn’t save these changes. Nothing was changed.</p>}
      {!failed && unmade > 0 && (
        <p className="study-ai-changes-note">
          {count(unmade, 'change')} {unmade === 1 ? 'wasn’t' : 'weren’t'} made.
        </p>
      )}
      {applied.length > 0 && (
        <ul className="study-ai-change-list">
          {applied.flatMap((result) => result.plan.actions.map((action, i) => <Change key={`${result.index}-${i}`} action={action} />))}
        </ul>
      )}
      {undone && undo.kept > 0 && (
        <p className="study-ai-changes-note">
          {count(undo.kept, 'item')} changed since, so Undo left {undo.kept === 1 ? 'that change' : 'those changes'} as {undo.kept === 1 ? 'it is' : 'they are'}.
        </p>
      )}
      {undo?.status === 'failed' && (
        <p role="alert" className="study-ai-changes-note">
          Couldn’t undo these changes. Try again.
        </p>
      )}
      {state === 'applied' && undo && undo.status !== 'undone' && (
        <div className="study-ai-changes-actions">
          <Button variant="ghost" disabled={undo.status === 'undoing'} onClick={onUndo}>
            <UndoIcon />
            Undo
          </Button>
        </div>
      )}
    </div>
  );
}

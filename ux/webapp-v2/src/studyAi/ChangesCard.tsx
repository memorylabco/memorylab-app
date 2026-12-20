import type { InterruptPayload, Message, OperationAction, OperationDecision, OperationPlan } from '@memorylab/agent';
import { useId, useState } from 'react';

import { Button } from '../components/Button';
import { CheckIcon } from '../components/icons';
import { changeLines, changeText, type ChangeIcon } from './changeLines';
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

function Line({ action }: { action: OperationAction }) {
  const line = changeLines[action.type]?.(action);
  if (!line) return <span>{action.label}</span>;
  return (
    <span className="study-ai-change-text">
      <span>
        {line.lead}
        <strong>{line.name}</strong>
        {line.tail}
      </span>
      {line.detail && <span className="study-ai-change-detail">{line.detail}</span>}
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

/** The changes the agent proposed in one turn, to apply, edit or cancel together. */
export function ProposedChanges({ review, disabled, onAnswer }: { review: Review; disabled: boolean; onAnswer: (value: OperationDecision) => void }) {
  // A review from before the turn's reviews were sent together shows only itself.
  const plans: OperationPlan[] = review.plans ? review.plans.slice(review.index) : [review.value];
  const [editing, setEditing] = useState(false);
  const [ticked, setTicked] = useState(() => plans.map(() => true));
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [sent, setSent] = useState(false);
  const title = useId();
  const chosen = ticked.filter(Boolean).length;
  const off = disabled || sent;

  const decide = (apply: boolean): OperationDecision[] =>
    plans.map((plan, i) => {
      if (!apply || !ticked[i]) return { approvedActions: [] };
      const draft = drafts[i];
      const [action] = plan.actions;
      if (!draft || !action) return { approvedActions: plan.actions };
      return { approvedActions: [{ ...action, label: draft.title, payload: { ...action.payload, ...draft } }] };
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
        <ul className="study-ai-change-list">
          {plans.map((plan, i) => {
            const action = plan.actions[0];
            if (!action) return null;
            const draft = drafts[i] ?? { title: String(action.payload?.title ?? ''), content: String(action.payload?.content ?? '') };
            if (!editing) return <Change key={i} action={action} />;
            return (
              <li key={i} className="study-ai-change" data-off={!ticked[i] || undefined}>
                <input
                  type="checkbox"
                  className="study-ai-change-tick"
                  aria-label={changeText(action)}
                  checked={ticked[i]}
                  disabled={off}
                  onChange={(event) => setTicked((before) => before.map((value, j) => (j === i ? event.target.checked : value)))}
                />
                {action.type === 'create_note' && ticked[i] ? (
                  <span className="study-ai-change-edit">
                    <input
                      aria-label="Title"
                      className="study-ai-answer"
                      value={draft.title}
                      disabled={off}
                      onChange={(event) => setDrafts((before) => ({ ...before, [i]: { ...draft, title: event.target.value } }))}
                    />
                    <textarea
                      aria-label="Text"
                      className="study-ai-answer study-ai-change-content"
                      rows={4}
                      value={draft.content}
                      disabled={off}
                      onChange={(event) => setDrafts((before) => ({ ...before, [i]: { ...draft, content: event.target.value } }))}
                    />
                  </span>
                ) : (
                  <Line action={action} />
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

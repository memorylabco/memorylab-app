import type { InterruptPayload, Message, OperationAction, OperationDecision, OperationPlan } from '@memorylab/agent';
import { editableFields, editedChange, proposedDraft, type ChangeDraft } from '@memorylab/agent/changeEdits';
import { changeLines, changesNothing, changeText, type ChangeIcon } from '@memorylab/agent/changeLines';
import { applyLabel, changesToReview, outcomeOf, type UndoState } from '@memorylab/agent/changeParts';
import { useId, useLayoutEffect, useRef, useState } from 'react';

import { Button } from '../components/Button';
import { CheckIcon } from '../components/icons';
import { useUnsavedText } from '../update/typedText';
import { ChangeBody } from './ChangeBody';

type Review = Extract<InterruptPayload, { type: 'operation-review' }>;
type Result = Extract<Message, { role: 'operation-result' }>;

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

// About as many lines as the text takes in the card, within reason.
const rowsFor = (content: string) => Math.min(14, Math.max(4, content.split('\n').reduce((rows, line) => rows + 1 + Math.floor(line.length / 42), 0)));

function Fields({ action, draft, disabled, onChange }: { action: OperationAction; draft: ChangeDraft; disabled: boolean; onChange: (draft: ChangeDraft) => void }) {
  return (
    <span className="study-ai-change-edit">
      <input
        aria-label="Title"
        className="study-ai-answer"
        value={draft.title}
        disabled={disabled}
        onChange={(event) => onChange({ ...draft, title: event.target.value })}
      />
      {editableFields(action).content && (
        <textarea
          aria-label="Text"
          className="study-ai-answer study-ai-change-content"
          rows={rowsFor(proposedDraft(action).content)}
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
  const [drafts, setDrafts] = useState<Record<number, ChangeDraft>>({});
  const [sent, setSent] = useState(false);
  useUnsavedText(!sent && Object.keys(drafts).length > 0);
  const title = useId();
  const list = useRef<HTMLUListElement>(null);
  // Not as a field shows, or ticking a change again would take the focus from its box.
  useLayoutEffect(() => {
    if (editing) list.current?.querySelector<HTMLElement>('.study-ai-answer')?.focus();
  }, [editing]);
  const shown = plans.map((plan, i) => plan.actions.map((action) => editedChange(action, drafts[i])));
  const chosen = shown.map((actions, i) => (ticked[i] && !actions.every(changesNothing) ? actions : []));
  const count = chosen.filter((actions) => actions.length > 0).length;
  const off = disabled || sent;

  const decide = (apply: boolean): OperationDecision[] => chosen.map((actions) => ({ approvedActions: apply ? actions : [] }));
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
          {changesToReview(plans.length)}
        </span>
        <ul ref={list} className="study-ai-change-list">
          {plans.map((plan, i) => {
            const action = plan.actions[0];
            if (!action) return null;
            const fields = editing && ticked[i] && editableFields(action).title;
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
                <Line action={shown[i]![0]!} withNotes={false} />
                {fields ? (
                  <Fields
                    action={action}
                    draft={drafts[i] ?? proposedDraft(action)}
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
          <Button variant="primary" disabled={off || count === 0} onClick={() => send(true)}>
            {applyLabel(count)}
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
  const { heading, state, notes, made } = outcomeOf(results, undo);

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
      {notes.map((note) => (
        <p key={note} className="study-ai-changes-note">
          {note}
        </p>
      ))}
      {made.length > 0 && (
        <ul className="study-ai-change-list">
          {made.map((action, i) => (
            <Change key={i} action={action} />
          ))}
        </ul>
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

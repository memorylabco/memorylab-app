import type { Message, OperationAction, OperationDecision, OperationPlan } from '@memorylab/agent';
import { chosenChanges, editableFields, proposedDraft, type ChangeDraft } from '@memorylab/agent/changeEdits';
import { changeLines, changeText } from '@memorylab/agent/changeLines';
import {
  applyLabel,
  changeParts,
  changesToReview,
  isCut,
  outcomeOf,
  wordsShown,
  type ChangePart,
  type ShownEdit,
  type UndoState,
} from '@memorylab/agent/changeParts';
import { getDocument, type Database } from '@memorylab/storage';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { onAccent, PillButton } from '@/capture/parts';
import { CheckIcon } from '@/components/icons';
import { largestScale, Text } from '@/components/Text';
import { Markdown } from '@/markdown/Markdown';
import { Report } from '@/report/Report';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { answerPlace } from '@/writing/keptWriting';
import { useKeepWriting, useWritingLeft } from '@/writing/useKeptWriting';
import { reportedChanges } from './reported';
import { stopKey, type Review } from './useStudyAi';

type Result = Extract<Message, { role: 'operation-result' }>;

// About ten lines of text.
const TALLEST = 220;

/** A change in one line, with what else it does under it. */
function Line({ action, detail = true }: { action: OperationAction; detail?: boolean }) {
  const colors = useColors();
  const line = changeLines[action.type]?.(action);
  if (!line) return <Text style={[styles.line, { color: colors.ink }]}>{action.label}</Text>;
  return (
    <View style={styles.lines}>
      <Text style={[styles.line, { color: colors.ink }]}>
        {line.lead}
        <Text style={styles.name}>{line.name}</Text>
        {line.tail}
      </Text>
      {detail && line.detail && <Text style={[styles.detail, { color: colors.secondary }]}>{line.detail}</Text>}
    </View>
  );
}

/** Part of a change, cut short with a button that shows all of it. `cut` says the closed `children` leave text out. */
function Long({ label, cut = false, children }: { label: string; cut?: boolean; children: (open: boolean) => ReactNode }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState(0);
  const tall = height > TALLEST;
  return (
    <View accessibilityLabel={label} style={[styles.part, { backgroundColor: colors.sunken }]}>
      <Text style={[styles.partLabel, { color: colors.secondary }]}>{label}</Text>
      <View style={!open && styles.closed}>
        <View onLayout={({ nativeEvent }) => !open && setHeight(nativeEvent.layout.height)} style={styles.whole}>
          {children(open)}
        </View>
      </View>
      {(tall || cut) && (
        <PillButton label={open ? 'Show less' : 'Show all'} variant="plain" onPress={() => setOpen(!open)} style={styles.toggle} />
      )}
    </View>
  );
}

const spoken = ({ kind, text }: ShownEdit) =>
  kind === 'removed' ? `Removed: ${text.trim()}.` : kind === 'added' ? `Added: ${text.trim()}.` : text.trim();

function Part({ part }: { part: ChangePart }) {
  const colors = useColors();
  const body = [styles.body, { color: colors.body }];
  if (part.kind === 'text') {
    return <Long label={part.label}>{() => <Markdown text={part.markdown} style={[styles.body, { color: part.old ? colors.secondary : colors.body }]} />}</Long>;
  }
  if (part.kind === 'notes') {
    return (
      <Long label={part.label}>
        {() =>
          part.notes.map(({ title, rest }, at) => (
            <Text key={at} style={body}>
              <Text style={[styles.name, { color: colors.ink }]}>{title}</Text>
              {rest}
            </Text>
          ))
        }
      </Long>
    );
  }
  return (
    <Long label={part.label} cut={isCut(part.edits)}>
      {(open) => {
        const shown = wordsShown(part.edits, open);
        return (
          // A screen reader says nothing of a line through words, or under them.
          <Text accessibilityLabel={shown.map(spoken).join(' ')} style={body}>
            {shown.map(({ kind, text }, at) =>
              kind === 'removed' || kind === 'added' ? (
                <Text key={at} style={kind === 'removed' ? [styles.removed, { color: colors.danger }] : [styles.added, { color: colors.success }]}>
                  {text}
                </Text>
              ) : (
                text
              ),
            )}
          </Text>
        );
      }}
    </Long>
  );
}

/** Everything a change does that its line doesn't say. */
function Parts({ action }: { action: OperationAction }) {
  const id = String(action.payload?.id ?? '');
  // The note as it is now, which can have been edited since Study AI proposed the change.
  const note = useContent(useCallback((db: Database, userId: string) => (id ? getDocument(db, userId, id) : undefined), [id]));
  return changeParts(action, note).map((part) => <Part key={part.label} part={part} />);
}

function Tick({ action, ticked, disabled, onPress }: { action: OperationAction; ticked: boolean; disabled: boolean; onPress(): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={changeText(action)}
      accessibilityState={{ checked: ticked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.tick}
    >
      <View style={[styles.box, ticked ? { backgroundColor: colors.accent } : { borderWidth: 2, borderColor: colors.radio }]}>
        {ticked && <CheckIcon color={onAccent} size={16} />}
      </View>
      <View style={[styles.ticked, !ticked && styles.off]}>
        <Line action={action} detail={!action.payload?.list} />
      </View>
    </Pressable>
  );
}

function Fields({ action, draft, disabled, onChange }: { action: OperationAction; draft: ChangeDraft; disabled: boolean; onChange(draft: ChangeDraft): void }) {
  const colors = useColors();
  const field = {
    multiline: true,
    scrollEnabled: false,
    editable: !disabled,
    maxFontSizeMultiplier: largestScale(styles.field),
    style: [styles.field, { color: colors.ink, backgroundColor: colors.background, borderColor: colors.border }],
  };
  return (
    <>
      <TextInput
        {...field}
        accessibilityLabel="Title"
        placeholder="Title"
        placeholderTextColor={colors.secondary}
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
        value={draft.title}
        onChangeText={(title) => onChange({ ...draft, title: title.replace(/\r\n|[\r\n\u2028\u2029]/g, ' ') })}
      />
      {editableFields(action).content && (
        <TextInput
          {...field}
          accessibilityLabel="Text"
          placeholder="Text"
          placeholderTextColor={colors.secondary}
          value={draft.content}
          onChangeText={(content) => onChange({ ...draft, content })}
        />
      )}
    </>
  );
}

type Asked = {
  /** What the person said that led to the changes. */
  message: string | undefined;
  /** Called as a report opens over the conversation. */
  beforeReport(): void;
};

type Props = Asked & { threadId: string; review: Review; disabled: boolean; onAnswer(decision: OperationDecision): void };

/** What the user has chosen and edited, by each change's place in the turn. */
type Edits = { unticked: number[]; drafts: Record<number, ChangeDraft> };

/** The changes Study AI proposed in one turn, to apply, edit or cancel together. Edits are kept until it is answered. */
export function ProposedChanges({ threadId, review, disabled, message, beforeReport, onAnswer }: Props) {
  const colors = useColors();
  // A review from before the turn's reviews were sent together shows only itself.
  const plans = review.plans ? review.plans.slice(review.index) : [review.value];
  const place = answerPlace(threadId, stopKey(review));
  const left = useWritingLeft<Edits>(place);
  const [editing, setEditing] = useState(left !== undefined);
  const [{ unticked, drafts }, setEdits] = useState<Edits>(left ?? { unticked: [], drafts: {} });
  useKeepWriting(place, unticked.length || Object.keys(drafts).length ? { unticked, drafts } : null);
  const changes = chosenChanges(plans, (at) => !unticked.includes(at), drafts);
  const count = changes.filter(({ chosen }) => chosen.length > 0).length;

  const tick = (at: number) =>
    setEdits((now) => ({ ...now, unticked: now.unticked.includes(at) ? now.unticked.filter((each) => each !== at) : [...now.unticked, at] }));
  const decide = (apply: boolean) => {
    const [first, ...later] = changes.map(({ chosen }) => ({ approvedActions: apply ? chosen : [] }));
    onAnswer({ ...first, ...(review.plans ? { later } : {}) });
  };
  return (
    <View style={styles.proposed}>
      <Text style={[styles.lead, { color: colors.ink }]}>Here’s what I’ll change. Nothing happens until you apply it.</Text>
      <View accessibilityLabel={changesToReview(plans.length)} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.ink }]}>
        <Text style={[styles.heading, { color: colors.ink }]}>{changesToReview(plans.length)}</Text>
        {plans.map(({ actions: [action] }, at) => {
          if (!action) return null;
          const edited = changes[at].actions[0];
          const ticked = !unticked.includes(at);
          return (
            <View key={at} style={styles.change}>
              {editing ? (
                <Tick action={edited} ticked={ticked} disabled={disabled} onPress={() => tick(at)} />
              ) : (
                <Line action={edited} detail={!action.payload?.list} />
              )}
              {ticked &&
                (editing && editableFields(action).title ? (
                  <Fields
                    action={action}
                    draft={drafts[at] ?? proposedDraft(action)}
                    disabled={disabled}
                    onChange={(draft) => setEdits((now) => ({ ...now, drafts: { ...now.drafts, [at]: draft } }))}
                  />
                ) : (
                  <Parts action={action} />
                ))}
            </View>
          );
        })}
        <View style={styles.actions}>
          <PillButton label={applyLabel(count)} disabled={disabled || count === 0} onPress={() => decide(true)} />
          {!editing && <PillButton label="Edit" variant="outline" disabled={disabled} onPress={() => setEditing(true)} />}
          <PillButton label="Cancel" variant="plain" disabled={disabled} onPress={() => decide(false)} />
          <ReportChanges plans={plans} message={message} beforeReport={beforeReport} />
        </View>
      </View>
    </View>
  );
}

function ReportChanges({ plans, message, beforeReport }: Asked & { plans: OperationPlan[] }) {
  return (
    <Report
      reported={() => ({ kind: 'noteChanges', text: reportedChanges(plans), message })}
      name="Report changes"
      beforeOpen={beforeReport}
    />
  );
}

type ReviewedProps = Asked & { results: Result[]; undo: UndoState | undefined; onUndo(): void };

/** What became of one turn's changes, with Undo while the app holds what they replaced. */
export function ReviewedChanges({ results, undo, message, beforeReport, onUndo }: ReviewedProps) {
  const colors = useColors();
  const { heading, state, notes, made } = outcomeOf(results, undo);
  return (
    <View accessibilityLabel={heading} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.done}>
        {state === 'applied' && <CheckIcon color={colors.link} />}
        <Text style={[styles.heading, { color: colors.ink }]}>{heading}</Text>
      </View>
      {notes.map((note) => (
        <Text key={note} style={[styles.detail, { color: colors.secondary }]}>
          {note}
        </Text>
      ))}
      {made.map((action, at) => (
        <Line key={at} action={action} />
      ))}
      {undo?.status === 'failed' && (
        <Text accessibilityRole="alert" style={[styles.detail, { color: colors.ink }]}>
          Couldn’t undo these changes. Try again.
        </Text>
      )}
      <View style={styles.actions}>
        {state === 'applied' && undo && (
          <PillButton label="Undo" variant="outline" disabled={undo.status === 'undoing'} onPress={onUndo} />
        )}
        <ReportChanges plans={results.map(({ proposed, plan }) => proposed ?? plan)} message={message} beforeReport={beforeReport} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  proposed: {
    marginTop: 14,
    gap: 10,
  },
  lead: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  card: {
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  heading: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    lineHeight: 21,
  },
  done: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  change: {
    gap: 8,
  },
  lines: {
    gap: 2,
  },
  tick: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    minHeight: 44,
    paddingVertical: 9,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ticked: {
    flex: 1,
  },
  off: {
    opacity: 0.6,
  },
  field: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 11,
    fontFamily: fonts.body,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  line: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
  },
  name: {
    fontFamily: fonts.bodyBold,
  },
  detail: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  part: {
    gap: 6,
    padding: 12,
    borderRadius: 12,
  },
  partLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
    lineHeight: 17,
  },
  closed: {
    maxHeight: TALLEST,
    overflow: 'hidden',
  },
  whole: {
    // Its own height, not the most it is shown at.
    flexShrink: 0,
    gap: 4,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  removed: {
    textDecorationLine: 'line-through',
  },
  added: {
    fontFamily: fonts.bodySemiBold,
    textDecorationLine: 'underline',
  },
  toggle: {
    alignSelf: 'flex-start',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
});

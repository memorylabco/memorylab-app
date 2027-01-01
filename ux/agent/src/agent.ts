import { AIMessage, HumanMessage, ToolMessage, type BaseMessage, type ToolCall } from '@langchain/core/messages';
import type { RunnableConfig } from '@langchain/core/runnables';
import { Command, END, GraphInterrupt, START, StateGraph, type Interrupt } from '@langchain/langgraph';

import type { AiMessage } from './ai';
import { CUT_SHORT, isCutShort } from './answerLimit';
import { followTitles } from './changeEdits';
import { keepsTitle } from './changeLines';
import type { AppliedBatch, AppliedTurn } from './changes';
import { StorageCheckpointSaver } from './checkpointSaver';
import { answersGiven, ask, outsideAnyRun } from './interrupts';
import type { AgentContext } from './context';
import { signedInUser } from './context';
import { argsShown, leftOut, operationPlan, planMade } from './plans';
import { toServerMessages } from './serverMessages';
import { stagingStorage } from './staging';
import { AgentState, type AgentStateType, type PendingReview, type QuizSession } from './state';
import { agentTools, draftingTools, WRITE_TOOLS } from './tools';
import { draftedNote } from './tools/draft';
import { askUser, type StartQuizArgs } from './tools/interaction';
import type { QuizRecord, QuizScope, StartedQuiz } from './quizRecord';
import type {
  Draft,
  DraftedNote,
  DraftMark,
  InterruptPayload,
  Message,
  MessageAttachment,
  OperationDecision,
  OperationPlan,
  QuizDifficulty,
  ReadSource,
  SavedAs,
} from './types';
import { editedSince, losesUnread } from './wholeNote';

export type RunCallbacks = {
  onToken?(token: string): void;
  onStatus?(status: string): void;
  /** Called once a tool the status named has run; `ok` is false when it failed. */
  onToolEnd?(name: string, ok: boolean): void;
  /** Called when the agent stops for the user; the run then returns '' and waits for `resume`. */
  onInterrupt?(payload: InterruptPayload): void;
  /** Called once the user's approved changes are saved, with what Undo needs to put back. */
  onApplied?(batch: AppliedBatch): void;
  /**
   * Called when the model starts a quiz, which the screen then runs in its own card; resolves to the quiz, which the
   * thread then shows until it is finished, or only its title, or null when there is nothing to quiz on. Without it, the
   * thread asks the questions itself.
   */
  onQuiz?(request: StartQuizArgs): Promise<StartedQuiz | string | null>;
};

export type SendOptions = RunCallbacks & {
  attachments?: MessageAttachment[];
  tags?: string[];
  /** Keeps the thread as it was on this device, for `takeBack` to put back. */
  canTakeBack?: boolean;
};

export type ResumeOptions = RunCallbacks & {
  /**
   * The question answered, as the agent reported it. Unless the thread still waits on that question, nothing runs, and
   * `onInterrupt` is given the question it waits on instead, if any.
   */
  question?: InterruptPayload;
};

/**
 * A message left without an answer; `at` names where its run ended. `applied` is what was saved of the changes it was
 * cut off on.
 */
export type Unanswered = { canRetry: boolean; at: string; applied?: AppliedBatch };

const TOOL_STATUS: Record<string, string> = {
  search_notes: 'Searching notes...',
  get_topics: 'Fetching topics...',
  get_decks: 'Fetching decks...',
  get_pages: 'Fetching pages...',
  get_notes_by_topic: 'Fetching notes...',
  get_notes_by_deck: 'Fetching notes...',
  get_notes_by_id: 'Fetching note...',
  get_tags: 'Fetching tags...',
  find_related_notes: 'Finding related notes...',
  create_note: 'Creating note...',
  update_note: 'Updating note...',
  move_note: 'Moving notes...',
  bulk_update_notes: 'Updating notes...',
  archive_note: 'Archiving note...',
  delete_note: 'Deleting note...',
  create_topic: 'Creating topic...',
  create_deck: 'Creating deck...',
  start_quiz: 'Preparing quiz...',
  ask_user: 'Asking for clarification...',
  draft_note: 'Drafting note...',
};

const MAX_QUIZ_QUESTIONS = 20;

// Names no subgraph, so LangGraph keeps nothing of its own here.
const BEFORE_MESSAGE = 'before-message';

const NO_REPLY = 'Agent failed to generate a response';

// The content API sends nothing of an answer that calls a tool and is cut off at its length limit.
const TOO_LONG = '[Nothing of your last answer reached the user, most likely as it was too long. Answer again, in far fewer words.]';
const TOO_LONG_CHANGE =
  "[Nothing of your last answer reached the user, most likely as it was too long: one answer can't hold a long note's text. " +
  "Don't write the note out. If the change is to some of its words, call update_note with replace, with an entry for each place, and to add to it, with add. " +
  'If most of the note would change, as in a translation or a new tone, make no change: tell the user the note is too long for you to rewrite in one go, ' +
  'and offer to do one part of it that they name.]';

const SECOND_REWRITE =
  "Nothing was put to the user: another call in this turn already changes this note's text. Put all of its text changes in one call, or make this one once the user has answered.";

const normalizeQuestion = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();

function nextDifficulty(difficulty: QuizDifficulty, correct: boolean): QuizDifficulty {
  if (correct) return difficulty === 'easy' ? 'medium' : 'hard';
  return difficulty === 'hard' ? 'medium' : 'easy';
}

const lastMessage = (state: Pick<AgentStateType, 'messages'>) => state.messages[state.messages.length - 1] as AIMessage;

const NOT_SAVED = 'Tool error: Nothing was changed: Study AI was cut off before this was saved.';
const MAYBE_SAVED =
  'Tool error: Study AI was cut off as this was saved, so it may or may not have been made. Read the notes it is about before you propose it again.';
const CUT_OFF = 'Tool error: Study AI was cut off before this was answered.';

/** The ids of the calls the tools node makes changes for: those the user approved. */
const savesFor = ({ pendingReview, ...state }: AgentStateType): string[] => {
  // A release that kept no reviews put every change to the user, and kept what they answered.
  const put = (id: string) => (pendingReview ? pendingReview.calls.some((call) => call.id === id) : !!state.pendingOperationResults?.length);
  return (lastMessage(state).tool_calls ?? [])
    .filter(({ id, name }) => WRITE_TOOLS.has(name) && put(id!) && !(state.pendingDeclinedIds ?? []).includes(id!) && pendingReview?.settled[id!] === undefined)
    .map(({ id }) => id!);
};

type ToolsOutput = { messages: BaseMessage[]; pendingQuiz?: QuizSession };

// What the tools node leaves of a review once it has run.
const settled = { pendingReview: null, pendingDeclinedIds: [], pendingOperationResults: [], pendingArgOverrides: {} };

// Each has an id, so that a thread given one it has keeps one.
type KeptMessage = { id: string; answers?: string; content: string; kwargs: Record<string, unknown> };

const outputText = ({ messages, pendingQuiz }: ToolsOutput): string =>
  JSON.stringify({
    messages: messages.map((message): KeptMessage => ({
      id: message.id ?? crypto.randomUUID(),
      ...(message instanceof ToolMessage ? { answers: message.tool_call_id } : {}),
      content: message.content as string,
      kwargs: message.additional_kwargs,
    })),
    pendingQuiz,
  });

/** What the tools node gave, as kept with the changes it saved. */
function outputOf({ output }: AppliedTurn): Partial<AgentStateType> {
  const { messages, pendingQuiz } = JSON.parse(output) as { messages: KeptMessage[]; pendingQuiz?: QuizSession };
  return {
    messages: messages.map(({ id, answers, content, kwargs }) =>
      answers === undefined ? new HumanMessage({ id, content, additional_kwargs: kwargs }) : new ToolMessage({ id, tool_call_id: answers, content, additional_kwargs: kwargs }),
    ),
    ...settled,
    ...(pendingQuiz ? { pendingQuiz } : {}),
  };
}

/**
 * The Study AI for one signed-in session: its tools read and write through storage, and threads are `thread` documents.
 * `writes` names the write tools the model is offered, or gives all or none. A `drafting` agent drafts new notes, which
 * saves nothing, and is offered no write tool unless `writes` gives it some.
 */
export function createStudyAgent(
  context: AgentContext,
  { drafting = false, writes = !drafting }: { writes?: boolean | readonly string[]; drafting?: boolean } = {},
) {
  const offered = (name: string) => !WRITE_TOOLS.has(name) || (Array.isArray(writes) ? writes.includes(name) : writes === true);
  // A turn's writes wait in a batch while its tools run, and are saved together.
  const staging = stagingStorage(context.storage);
  const staged = { ...context, storage: staging.tools };
  // The ids of the thread's drafts as the tools node starts, which a draft can replace.
  let drafted = new Set<string>();
  // Write tools read the turn's earlier changes; read tools read the content as it was before the turn.
  const writing = agentTools(staged).filter((tool) => WRITE_TOOLS.has(tool.name));
  // A change another app proposed is made once it is approved here, whether or not this one offers its tool.
  const tools = drafting
    ? [...draftingTools(context, (id) => drafted.has(id)), ...writing]
    : agentTools(context).map((tool) => writing.find((candidate) => candidate.name === tool.name) ?? tool);
  const definitions = tools.filter((tool) => offered(tool.name)).map((tool) => tool.definition);
  const preset = drafting ? 'phone-agent' : 'agent';

  // One run goes at a time, as the screen allows one message in flight.
  let callbacks: RunCallbacks = {};
  const emitToken = (token: string) => {
    try {
      callbacks.onToken?.(token);
    } catch {
      // A screen's failure doesn't stop the run.
    }
  };
  const emitStatus = (status: string) => {
    try {
      callbacks.onStatus?.(status);
    } catch {
      // A screen's failure doesn't stop the run.
    }
  };
  const emitToolEnd = (name: string, ok: boolean) => {
    try {
      callbacks.onToolEnd?.(name, ok);
    } catch {
      // A screen's failure doesn't stop the run.
    }
  };
  const emitApplied = (batch: AppliedBatch) => {
    try {
      callbacks.onApplied?.(batch);
    } catch {
      // A screen's failure doesn't stop the run.
    }
  };

  async function agentNode(state: AgentStateType, config: RunnableConfig): Promise<Partial<AgentStateType>> {
    emitStatus('Thinking...');
    const messages = toServerMessages(state.messages);
    const ask = (asked: AiMessage[]) => context.ai.stream({ messages: asked, tools: definitions, preset }, emitToken, config.signal);
    const drafted = draftedSinceAsked(state.messages);
    let { content, toolCalls } = await ask(messages);
    // Asked the same again, it would most likely write the same again. What it is told here isn't kept in the thread.
    if (!toolCalls?.length && !content.trim() && !drafted) {
      ({ content, toolCalls } = await ask([...messages, { role: 'user', content: definitions.some((tool) => tool.name === 'update_note') ? TOO_LONG_CHANGE : TOO_LONG }]));
    }
    if (!toolCalls?.length) {
      // Kept, an empty reply would end the thread's turn. A turn's drafts show with its reply, even an empty one.
      if (!content.trim() && !drafted) throw new Error(NO_REPLY);
      if (!isCutShort(content)) return { messages: [new AIMessage({ content })] };
      emitToken(CUT_SHORT);
      return { messages: [new AIMessage({ content: content + CUT_SHORT })] };
    }
    return {
      messages: [
        new AIMessage({
          content,
          tool_calls: toolCalls.map((call) => ({
            id: call.id,
            name: call.name,
            args: JSON.parse(call.arguments),
            type: 'tool_call' as const,
          })),
        }),
      ],
    };
  }

  /** Works out the turn's reviews, each on top of the changes before it, by making the changes in a batch it drops. */
  async function reviewOf(calls: ToolCall[], messages: BaseMessage[]): Promise<PendingReview> {
    const review: PendingReview = { calls: [], settled: {} };
    // A later change of the same text would hold the earlier one, and make it even if the user declined that.
    const rewritten = new Set<unknown>();
    staging.open();
    try {
      for (const call of calls) {
        const tool = tools.find((candidate) => candidate.name === call.name);
        if (!WRITE_TOOLS.has(call.name) || !tool) continue;
        const refusal = await tool.refusal(call.args);
        if (refusal !== undefined) {
          review.settled[call.id!] = `Tool error: ${refusal}`;
          continue;
        }
        const givesText = call.name === 'update_note' && ['content', 'replace', 'add'].some((field) => call.args[field] !== undefined);
        if (givesText && rewritten.has(call.args.id)) {
          review.settled[call.id!] = `Tool error: ${SECOND_REWRITE}`;
          continue;
        }
        let plan: OperationPlan;
        try {
          plan = await operationPlan(staged, context, call.name, call.args);
        } catch (error) {
          // A note can be edited as its change is worked out.
          review.settled[call.id!] = `Tool error: Nothing was put to the user: ${messageOf(error)}`;
          continue;
        }
        const unread = losesUnread(messages, call.args, plan);
        if (unread !== undefined) {
          review.settled[call.id!] = `Tool error: ${unread}`;
          continue;
        }
        const args = argsShown(call.name, call.args, plan);
        const before = staging.size();
        // It is worked out as if the turn's earlier changes were made, which the user can still decline.
        const given = before > 0 ? " With this turn's other changes made, which the user can still decline:" : '';
        try {
          const answer = (await tool.run.invoke(args)) as string;
          if (staging.size() === before) {
            const left = await leftOut(staged, call.name, call.args, args);
            const told = Object.keys(left).length > 0 ? withMore(answer, left) : answer;
            review.settled[call.id!] = `Nothing was put to the user, as this would change nothing.${given} ${told}`;
            continue;
          }
        } catch (error) {
          staging.dropAfter(before);
          review.settled[call.id!] = `Tool error: Nothing was put to the user.${given} ${messageOf(error)}`;
          continue;
        }
        if (givesText && plan.actions[0]?.payload?.content !== undefined) rewritten.add(call.args.id);
        review.calls.push({ id: call.id!, plan, args });
      }
    } finally {
      staging.close();
    }
    return review;
  }

  async function reviewNode(state: AgentStateType): Promise<Partial<AgentStateType>> {
    const calls = lastMessage(state).tool_calls ?? [];
    // The model can ask for a tool it wasn't offered, such as one an earlier turn in another app used.
    const unoffered = calls.filter((call) => !offered(call.name));
    const review = await reviewOf(calls.filter((call) => offered(call.name)), state.messages);
    for (const call of unoffered) {
      const instead = drafting && call.name === 'create_note' ? ' Use draft_note, whose draft the user saves.' : '';
      review.settled[call.id!] = `Tool error: Nothing was changed: ${call.name} isn’t offered here.${instead}`;
    }
    return { pendingReview: review };
  }

  /** The reviews of a thread an earlier release left waiting, which kept none, or none when they can't be told apart now. */
  async function reviewLeft(state: AgentStateType): Promise<PendingReview> {
    const calls = lastMessage(state).tool_calls ?? [];
    const review = await reviewOf(calls, state.messages);
    const writes = calls.filter((call) => WRITE_TOOLS.has(call.name));
    if (review.calls.length === writes.length) return review;
    const outdated = 'Tool error: Nothing was changed, as this was proposed before an update. Propose it again.';
    return { calls: [], settled: Object.fromEntries(writes.map((call) => [call.id!, review.settled[call.id!] ?? outdated])) };
  }

  // Stops once for each reviewed change, for the user to approve, edit or decline it.
  async function approvalNode(state: AgentStateType, config: RunnableConfig): Promise<Partial<AgentStateType>> {
    const pendingReview = state.pendingReview ?? (await reviewLeft(state));
    const writes = pendingReview.calls;
    const declined: string[] = [];
    const results: HumanMessage[] = [];
    const overrides: Record<string, Record<string, unknown>> = {};
    const plans = writes.map((call) => call.plan);
    const answered = new Map<number, OperationDecision>();
    const follow = followTitles();

    for (const [index, call] of writes.entries()) {
      const { plan } = call;
      const type = plan.actions[0]?.type;
      let decision = answered.get(index);
      if (!decision) {
        decision = ask<OperationDecision>(config, { type: 'operation-review', value: plan, index, total: writes.length, plans });
        const later = Array.isArray(decision.later) ? decision.later : [];
        later.forEach((next, offset) => answered.set(index + 1 + offset, next));
      }
      const approved = (decision.approvedActions?.length ?? 0) > 0;
      let finalPlan: OperationPlan = plan;
      let editedByUser = false;
      if (!approved) {
        declined.push(call.id);
      } else if (type === 'create_note') {
        const edited = decision.approvedActions[0]?.payload;
        if (edited) {
          const edits = editsTo(plan, edited);
          editedByUser = Object.keys(edits).length > 0;
          overrides[call.id] = { ...edits, ...(edited.tags !== undefined ? { tags: edited.tags } : {}) };
          finalPlan = { ...plan, actions: [{ ...plan.actions[0]!, ...decision.approvedActions[0] }] };
        }
      } else if (type === 'update_note') {
        const edited = editsTo(plan, decision.approvedActions[0]?.payload ?? {});
        editedByUser = Object.keys(edited).length > 0;
        const [action] = plan.actions;
        const made = follow({ ...action!, payload: { ...action!.payload, ...edited } }, true);
        overrides[call.id] = made.payload!.title !== undefined && keepsTitle(made.payload!) ? { ...edited, title: null } : edited;
        finalPlan = { ...plan, actions: [made] };
      }
      results.push(
        new HumanMessage({
          content: '',
          additional_kwargs: {
            operationResult: { plan: finalPlan, ...(editedByUser ? { proposed: plan } : {}), approved, index, total: writes.length, call: call.id },
          },
        }),
      );
    }
    return { pendingReview, pendingDeclinedIds: declined, pendingOperationResults: results, pendingArgOverrides: overrides };
  }

  async function toolsNode(state: AgentStateType, config: RunnableConfig): Promise<Partial<AgentStateType>> {
    const declined = new Set(state.pendingDeclinedIds ?? []);
    const overrides = state.pendingArgOverrides ?? {};
    const review = state.pendingReview;
    const shown = new Map(review?.calls.map((call) => [call.id, call]));
    const clarifications: HumanMessage[] = [];
    let pendingQuiz: QuizSession | null = null;

    const calls = lastMessage(state).tool_calls ?? [];
    const turn = { threadId: config.configurable!.thread_id as string, message: lastMessage(state).id! };
    const saves = new Set(savesFor(state));
    if (saves.size > 0) {
      const before = await context.storage.read('studyAiTurn', signedInUser(context), turn);
      if (before && before !== 'started') {
        emitApplied({ id: before.batch, changes: before.changes });
        return outputOf(before);
      }
      await context.storage.write('startStudyAiTurn', signedInUser(context), turn);
    }
    drafted = draftIds(state.messages);
    const answered = new Map<string, ToolMessage>();
    const changed = new Set<string>();
    // A question stops the node, which runs again from the start once it's answered, so questions go before any change.
    // Only one is asked, as the thread keeps its answer only once the node ends. An earlier release asked them all, and
    // a thread it left waiting on a later one brings the answers to those before.
    const questions = calls.filter((call) => call.name === askUser.name);
    const asked = questions.slice(0, Math.max(1, answersGiven(config)));
    for (const call of questions.slice(asked.length)) {
      const content = 'Not asked: ask the user one question at a time. If you still need to know this, ask it next.';
      answered.set(call.id!, new ToolMessage({ tool_call_id: call.id!, content }));
    }
    const order = [...asked, ...calls.filter((call) => call.name !== askUser.name)];
    staging.open();
    for (const call of order) {
      if (declined.has(call.id!)) {
        answered.set(call.id!, new ToolMessage({ tool_call_id: call.id!, content: 'User declined.' }));
        continue;
      }
      const settled = review?.settled[call.id!];
      if (settled !== undefined) {
        answered.set(call.id!, new ToolMessage({ tool_call_id: call.id!, content: settled }));
        continue;
      }
      if (WRITE_TOOLS.has(call.name) && !saves.has(call.id!)) {
        // An earlier release could pass over a change it didn't offer.
        const content = 'Tool error: Nothing was changed: the user wasn’t shown this. Propose it again if it is still wanted.';
        answered.set(call.id!, new ToolMessage({ tool_call_id: call.id!, content }));
        continue;
      }
      const tool = tools.find((candidate) => candidate.name === call.name);
      if (!tool) {
        answered.set(call.id!, new ToolMessage({ tool_call_id: call.id!, content: `Unknown tool: ${call.name}` }));
        continue;
      }
      const before = staging.size();
      try {
        emitStatus(TOOL_STATUS[call.name] ?? `Running ${call.name}...`);
        const reviewed = shown.get(call.id!);
        const edits = overrides[call.id!];
        const args = { ...(reviewed?.args ?? call.args), ...edits };
        // The title it was put back to would undo a rename made elsewhere since.
        if (call.name === 'update_note' && args.title === null) delete args.title;
        const outdated = reviewed && (await editedSince(context, reviewed.plan));
        if (outdated) throw new Error(outdated);
        const result: unknown = await tool.run.invoke({ id: call.id, name: call.name, args, type: 'tool_call' }, config);
        if (staging.size() > before) changed.add(call.id!);
        const answer =
          result instanceof ToolMessage
            ? result
            : new ToolMessage({ tool_call_id: call.id!, content: typeof result === 'string' ? result : JSON.stringify(result) });
        const editedByUser = Object.fromEntries(Object.entries(edits ?? {}).filter(([field, value]) => field !== 'tags' && value !== null));
        const left = reviewed ? await leftOut(staged, call.name, call.args, reviewed.args) : {};
        const edited = Object.keys(editedByUser).length > 0;
        answered.set(
          call.id!,
          edited || Object.keys(left).length > 0
            ? new ToolMessage({ tool_call_id: call.id!, content: withMore(answer.content as string, { ...left, ...(edited ? { editedByUser } : {}) }) })
            : answer,
        );
        emitToolEnd(call.name, true);

        if (call.name === 'ask_user') {
          clarifications.push(
            new HumanMessage({
              content: '',
              additional_kwargs: {
                clarificationResult: { question: (call.args as { question: string }).question, answer: answer.content as string },
              },
            }),
          );
        }
        if (call.name === 'start_quiz' && callbacks.onQuiz) {
          let content: string;
          let started: StartedQuiz | undefined;
          try {
            const opened = await callbacks.onQuiz(call.args as StartQuizArgs);
            if (opened && typeof opened !== 'string') started = opened;
            content = opened
              ? `The quiz on "${started?.title ?? opened}" is open for the user in its own card, and its result is saved in this thread when they finish. ` +
                'Tell them in one short sentence. Ask no quiz questions here.'
              : 'There are no notes to quiz the user on. Say so in one short sentence.';
          } catch (error) {
            content = `Tool error: The quiz couldn’t open: ${messageOf(error)}`;
          }
          const kept = started ? { startedQuiz: { title: started.title, scope: started.scope } } : {};
          answered.set(call.id!, new ToolMessage({ tool_call_id: call.id!, content, additional_kwargs: kept }));
        } else if (call.name === 'start_quiz') {
          const { topic, notes = [], total } = call.args as StartQuizArgs;
          pendingQuiz = {
            topic,
            notes,
            shuffledNotes: [...notes].sort(() => Math.random() - 0.5),
            // Each note is asked about at most twice.
            total: Math.min(notes.length > 0 ? Math.min(total, notes.length * 2) : total, MAX_QUIZ_QUESTIONS),
            index: 0,
            difficulty: 'medium',
            history: [],
          };
        }
      } catch (error) {
        if (error instanceof GraphInterrupt) {
          // The node runs again from the start once the question is answered.
          staging.close();
          throw error;
        }
        staging.dropAfter(before);
        emitToolEnd(call.name, false);
        answered.set(call.id!, new ToolMessage({ tool_call_id: call.id!, content: `Tool error: ${messageOf(error)}` }));
      }
    }
    const writes = staging.close();

    const output = (saved: { batch?: string; failed?: true }): ToolsOutput => ({
      messages: [
        ...calls.map((call) => answered.get(call.id!)!),
        ...clarifications,
        ...(state.pendingOperationResults ?? []).map((message) => {
          const result = message.additional_kwargs?.operationResult as Record<string, unknown> | undefined;
          if (!result?.approved) return message;
          // A tool that failed, or found nothing to change, made no change.
          const outcome = changed.has(result.call as string) ? saved : { unchanged: true };
          const approved = result.plan as OperationPlan;
          const plan = 'batch' in outcome ? planMade(approved, answered.get(result.call as string)!.content as string) : approved;
          const proposed = plan === approved ? {} : { proposed: approved };
          return new HumanMessage({ content: '', additional_kwargs: { operationResult: { ...proposed, ...result, plan, ...outcome } } });
        }),
      ],
      ...(pendingQuiz ? { pendingQuiz } : {}),
    });

    if (writes.length === 0) return { ...output({}), ...settled };
    try {
      const batch = crypto.randomUUID();
      const applied = await context.storage.write('applyStudyAiTurn', signedInUser(context), turn, writes, { batch, output: outputText(output({ batch })) });
      emitApplied({ id: applied.batch, changes: applied.changes });
      return outputOf(applied);
    } catch (error) {
      for (const id of changed) {
        const content = `Tool error: Nothing was changed, as the changes couldn't be saved: ${messageOf(error)}`;
        answered.set(id, new ToolMessage({ tool_call_id: id, content }));
      }
      return { ...output({ failed: true }), ...settled };
    }
  }

  // Generating apart from asking means a replay after the user answers keeps the question they saw.
  async function quizGenerateNode(state: AgentStateType, config: RunnableConfig): Promise<Partial<AgentStateType>> {
    const quiz = state.pendingQuiz!;
    const note = quiz.shuffledNotes.length ? quiz.shuffledNotes[quiz.index % quiz.shuffledNotes.length] : null;
    const history = quiz.history.length
      ? quiz.history.map((entry, i) => `Q${i + 1}: ${entry.question} — ${entry.correct ? 'correct' : 'incorrect'}`).join('\n')
      : 'None yet.';
    const prompt = [
      `Topic: ${quiz.topic}`,
      `Target difficulty: ${quiz.difficulty}`,
      `Previous questions:\n${history}`,
      note ? `Reference note for this question:\n### ${note.title}\n${note.content}` : null,
    ]
      .filter(Boolean)
      .join('\n\n');
    const asked = quiz.history.map((entry) => normalizeQuestion(entry.question));
    const skip = (reason: string) => {
      emitToken(`*Question skipped — ${reason}.*\n\n`);
      const index = quiz.index + 1;
      return { pendingQuiz: index >= quiz.total ? null : { ...quiz, index }, pendingQuizQuestion: null };
    };

    emitStatus(`Generating question ${quiz.index + 1} of ${quiz.total}...`);
    let reply = '';
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const retry =
          attempt > 0
            ? '\n\nIMPORTANT: Your previous attempt generated a question too similar to one already asked. Generate a completely different question.'
            : '';
        reply = await context.ai.complete(
          { messages: [{ role: 'user', content: prompt + retry }], preset: 'quiz-generation' },
          config.signal,
        );
        try {
          if (!asked.includes(normalizeQuestion((JSON.parse(reply) as { question: string }).question))) break;
        } catch {
          break;
        }
      }
    } catch (error) {
      if (config.signal?.aborted) throw error;
      return skip('could not be generated due to a content restriction');
    }
    try {
      const { question, choices, correctAnswer } = JSON.parse(reply) as { question: string; choices: string[]; correctAnswer: string };
      return { pendingQuizQuestion: { question, choices, correctAnswer, index: quiz.index, total: quiz.total } };
    } catch {
      return skip('response could not be parsed');
    }
  }

  async function quizEvalNode(state: AgentStateType, config: RunnableConfig): Promise<Partial<AgentStateType>> {
    if (!state.pendingQuizQuestion) return {};
    const { question, choices, correctAnswer, index, total } = state.pendingQuizQuestion;
    const quiz = state.pendingQuiz!;

    const userAnswer = ask<string>(config, {
      type: 'quiz-question',
      value: { question: { question, choices }, correctAnswer, index, total },
    });

    emitStatus('Evaluating answer...');
    const correct = userAnswer.trim().toLowerCase() === correctAnswer.trim().toLowerCase();
    const evaluation = `Question: ${question}\nChoices: ${choices.join(', ')}\nCorrect answer: ${correctAnswer}\nUser's answer: ${userAnswer}`;
    try {
      await context.ai.stream({ messages: [{ role: 'user', content: evaluation }], preset: 'quiz-evaluation' }, emitToken, config.signal);
    } catch (error) {
      if (config.signal?.aborted) throw error;
      emitToken('*Feedback unavailable due to a content restriction.*');
    }
    const last = index + 1 >= total;
    if (last) emitToken('\n\n');

    return {
      messages: [
        new HumanMessage({
          content: '',
          additional_kwargs: { quizResult: { question, choices, correctAnswer, userAnswer, index, total } },
        }),
      ],
      pendingQuiz: last
        ? null
        : {
            ...quiz,
            index: index + 1,
            difficulty: nextDifficulty(quiz.difficulty, correct),
            history: [...quiz.history, { question, correct }],
          },
      pendingQuizQuestion: null,
    };
  }

  const afterAgent = (state: AgentStateType) => (lastMessage(state).tool_calls?.length ? 'review' : END);
  const afterTools = (state: AgentStateType) => (state.pendingQuiz ? 'quizGenerate' : 'agent');

  //   START → agent ─(tool calls)→ review → approval → tools ─(start_quiz)→ quizGenerate → quizEval ─(more)→ quizGenerate …
  //             └─(text)→ END                              └─(other tools)→ agent                └─(done)→ agent
  type Node = (state: AgentStateType, config: RunnableConfig) => Promise<Partial<AgentStateType>>;
  const saver = new StorageCheckpointSaver(context);
  const graphOf = (nodes: Record<'agent' | 'review' | 'approval' | 'tools' | 'quizGenerate' | 'quizEval', Node>) =>
    new StateGraph(AgentState)
      .addNode('agent', nodes.agent)
      .addNode('review', nodes.review)
      .addNode('approval', nodes.approval)
      .addNode('tools', nodes.tools)
      .addNode('quizGenerate', nodes.quizGenerate)
      .addNode('quizEval', nodes.quizEval)
      .addEdge(START, 'agent')
      .addConditionalEdges('agent', afterAgent, ['review', END])
      .addEdge('review', 'approval')
      .addEdge('approval', 'tools')
      .addConditionalEdges('tools', afterTools, ['quizGenerate', 'agent'])
      .addEdge('quizGenerate', 'quizEval')
      .addConditionalEdges('quizEval', afterTools, ['quizGenerate', 'agent'])
      .compile({ checkpointer: saver });
  const graph = graphOf({
    agent: agentNode,
    review: reviewNode,
    approval: approvalNode,
    tools: toolsNode,
    quizGenerate: quizGenerateNode,
    quizEval: quizEvalNode,
  });

  const never: Node = async () => {
    throw new Error('A wait is made again without going on');
  };
  // Asks what the step a thread waits at asked, and does nothing else. It has the graph's own shape, as LangGraph names
  // a stop after its step's place in it.
  const asking = graphOf({
    agent: never,
    review: never,
    approval: approvalNode,
    tools: async (state, config) => {
      const call = lastMessage(state).tool_calls?.find((candidate) => candidate.name === askUser.name);
      if (call) await askUser.run.invoke({ id: call.id, name: call.name, args: call.args, type: 'tool_call' }, config);
      return never(state, config);
    },
    quizGenerate: never,
    quizEval: quizEvalNode,
  });

  /** The thread as it is. One that waited on another device waits here too: what it asked syncs, but not that it stopped. */
  async function stateOf(threadId: string) {
    const read = () => outsideAnyRun(() => graph.getState(threadConfig(threadId)));
    const state = await read();
    const [step] = state.next;
    if (!step || state.tasks.some((task) => task.interrupts.length > 0)) return state;
    const { pendingReview, pendingQuizQuestion, messages } = state.values as AgentStateType;
    const asks =
      step === 'approval'
        ? !!pendingReview?.calls.length
        : step === 'quizEval'
          ? !!pendingQuizQuestion
          : // Approved changes in the same step may have been saved on the other device, and going on would make them twice.
            step === 'tools' && !savesFor(state.values as AgentStateType).length && !!(messages.at(-1) as AIMessage).tool_calls?.some((call) => call.name === askUser.name);
    if (!asks) return state;
    // A step that has gone further here than its question left word of it.
    const saved = await saver.getTuple(threadConfig(threadId));
    if (saved?.pendingWrites?.length) return state;
    await outsideAnyRun(async () => {
      for await (const _ of await asking.stream(null, threadConfig(threadId)));
    });
    return read();
  }

  /**
   * Adds messages to a thread outside a run. LangGraph takes such a change as the end of a turn, so where the thread
   * waits or was left unanswered, they go into its checkpoint as it stands, before what it is to go on from.
   */
  async function addMessages(threadId: string, added: BaseMessage[]) {
    const { next } = await stateOf(threadId);
    if (!next.length) {
      await outsideAnyRun(() => graph.updateState(threadConfig(threadId), { messages: added }, 'agent'));
      return;
    }
    const { checkpoint, metadata } = (await saver.getTuple(threadConfig(threadId)))!;
    const messages = checkpoint.channel_values.messages as BaseMessage[];
    const known = new Map(added.map((message) => [message.id, message]));
    const kept = messages.map((message) => known.get(message.id) ?? message);
    const last = kept.at(-1);
    const at = last instanceof ToolMessage ? kept.length : kept.length - 1;
    const fresh = added.filter((message) => !messages.some((other) => other.id === message.id));
    checkpoint.channel_values.messages = [...kept.slice(0, at), ...fresh, ...kept.slice(at)];
    await saver.put(threadConfig(threadId), checkpoint, metadata!, {});
  }

  let abortController: AbortController | null = null;

  const threadConfig = (threadId: string) => ({ configurable: { thread_id: threadId } });

  async function messagesOf(threadId: string): Promise<BaseMessage[]> {
    const state = await outsideAnyRun(() => graph.getState(threadConfig(threadId)));
    return (state.values?.messages ?? []) as BaseMessage[];
  }

  async function lastReply(threadId: string): Promise<string | undefined> {
    const messages = await messagesOf(threadId);
    const reply = [...messages].reverse().find((m) => m instanceof AIMessage && !m.tool_calls?.length);
    return reply?.content as string | undefined;
  }

  type Outcome = { text: string; interrupted: boolean; stopped: boolean };

  async function run(input: unknown, threadId: string, tags: string[], run: RunCallbacks, controller = new AbortController()): Promise<Outcome> {
    abortController = controller;
    let text = '';
    let asked: InterruptPayload | undefined;
    callbacks = {
      onStatus: run.onStatus,
      onToolEnd: run.onToolEnd,
      onApplied: run.onApplied,
      onQuiz: run.onQuiz,
      onToken: (token) => {
        text += token;
        run.onToken?.(token);
      },
    };
    const signal = abortController.signal;
    try {
      await outsideAnyRun(async () => {
        const stream = await graph.stream(input as never, { ...threadConfig(threadId), tags, streamMode: ['custom', 'updates'], signal });
        for await (const chunk of stream) {
          const [mode, data] = chunk as unknown as [string, { __interrupt__?: Interrupt<InterruptPayload>[] }];
          if (mode === 'updates' && data?.__interrupt__ && !asked) asked = questionOf(data.__interrupt__[0]);
        }
      });
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      callbacks = {};
    }
    if (signal.aborted) return { text, interrupted: false, stopped: true };
    if (asked) run.onInterrupt?.(asked);
    return { text, interrupted: !!asked, stopped: false };
  }

  async function finish(threadId: string, result: Outcome, onToken?: (token: string) => void) {
    if (result.interrupted) return '';
    // A stopped run's answer is what it streamed, if anything: the thread's last reply belongs to an earlier turn.
    if (result.text || result.stopped) return result.text;
    const reply = await lastReply(threadId);
    if (reply) onToken?.(reply);
    return reply;
  }

  async function waitingOn(threadId: string): Promise<InterruptPayload | undefined> {
    const state = await stateOf(threadId);
    return questionOf(state.tasks.flatMap((task) => task.interrupts)[0] as Interrupt<InterruptPayload> | undefined);
  }

  /**
   * The turn a thread was cut off in as its approved changes were saved, and what became of them, or undefined. The
   * thread as saved is what counts: LangGraph adds to it the results of a step it never finished, and the questions.
   */
  async function cutOffSaving(threadId: string) {
    const saved = await saver.getTuple(threadConfig(threadId));
    const state = saved?.checkpoint.channel_values as AgentStateType | undefined;
    const asked = state?.messages?.at(-1);
    if (!state || !(asked instanceof AIMessage) || !asked.tool_calls?.some(({ name }) => WRITE_TOOLS.has(name))) return undefined;
    const message = asked.id!;
    const cut = { state, message, at: saved!.checkpoint.id };
    const turn = await context.storage.read('studyAiTurn', signedInUser(context), { threadId, message });
    if (turn && turn !== 'started') return { ...cut, applied: turn, started: true };
    const reviewed = (state.pendingOperationResults ?? []).length;
    const approved = reviewed > 0 && reviewed === (state.pendingReview?.calls.length ?? reviewed) && savesFor(state).length > 0;
    if (!approved || (await waitingOn(threadId))) return undefined;
    return { ...cut, applied: undefined, started: turn === 'started' };
  }

  /** Ends the tools step of the message a thread was cut off at, unless the thread has gone on since. */
  async function endTools(threadId: string, message: string, output: Partial<AgentStateType>) {
    const saved = await saver.getTuple(threadConfig(threadId));
    if ((saved?.checkpoint.channel_values as AgentStateType | undefined)?.messages.at(-1)?.id !== message) return;
    await outsideAnyRun(() => graph.updateState(threadConfig(threadId), output, 'tools'));
  }

  /**
   * Ends a step that was cut off as it saved approved changes, before anything is added to the thread. Left unanswered,
   * its calls would be told to the model as cancelled, and it could ask for changes that were made again.
   */
  async function endCutOff(threadId: string) {
    const cut = await cutOffSaving(threadId);
    if (!cut) return;
    const { state, message } = cut;
    if (cut.applied) return endTools(threadId, message, outputOf(cut.applied));
    const saves = new Set(savesFor(state));
    const declined = new Set(state.pendingDeclinedIds ?? []);
    const why = cut.started ? NOT_SAVED : MAYBE_SAVED;
    const answers = (lastMessage(state).tool_calls ?? []).map(({ id }) => {
      const content = saves.has(id!) ? why : declined.has(id!) ? 'User declined.' : (state.pendingReview?.settled[id!] ?? CUT_OFF);
      return new ToolMessage({ id: `${message}-${id}`, tool_call_id: id!, content });
    });
    const results = (state.pendingOperationResults ?? []).flatMap((kept) => {
      const result = kept.additional_kwargs?.operationResult as Record<string, unknown> | undefined;
      if (!result?.approved) return [kept];
      return cut.started ? [new HumanMessage({ id: `${message}-${result.call}-result`, content: '', additional_kwargs: { operationResult: { ...result, unchanged: true } } })] : [];
    });
    return endTools(threadId, message, { messages: [...answers, ...results], ...settled });
  }

  async function unanswered(threadId: string): Promise<Unanswered | undefined> {
    const cut = await cutOffSaving(threadId);
    if (cut) {
      // Another device can have saved the changes, so running the step again here could make them twice.
      if (!cut.applied) return { canRetry: cut.started, at: cut.at };
      return { canRetry: true, at: cut.at, applied: { id: cut.applied.batch, changes: cut.applied.changes } };
    }
    const { next, tasks, config } = await stateOf(threadId);
    if (!next.length || tasks.some((task) => task.interrupts.length > 0)) return undefined;
    return { canRetry: true, at: String(config.configurable?.checkpoint_id) };
  }

  /**
   * A mark for each draft saved as a note that the thread doesn't say is saved. The app can close once the note is saved,
   * or before an undone draft's note is deleted, so the note says which draft it is.
   */
  async function savedUntold(messages: BaseMessage[]): Promise<HumanMessage[]> {
    if (!drafting) return [];
    const unsaved = draftsIn(messages).filter((draft) => draft.status !== 'saved');
    if (!unsaved.length) return [];
    const user = signedInUser(context);
    const notes = await context.storage.read('notesFromDrafts', user, unsaved.map(({ id }) => id));
    return Promise.all(
      notes.map(async ({ id, draftId, title, topicId }) => {
        const deck = typeof topicId === 'string' ? await context.storage.read('getDocument', user, topicId) : undefined;
        const draft = unsaved.find((candidate) => candidate.id === draftId)!;
        return markMessage(draft, { status: 'saved', noteId: id }, { title: String(title), deck: deck ? String(deck.title) : null });
      }),
    );
  }

  /** Keeps the marks a thread lacks, so the model is told of them as it goes on. */
  async function tellSaved(threadId: string) {
    const untold = await savedUntold(await messagesOf(threadId));
    if (untold.length) await addMessages(threadId, untold);
  }

  const beforeConfig = (threadId: string) => ({ configurable: { thread_id: threadId, checkpoint_ns: BEFORE_MESSAGE } });

  async function keepBefore(threadId: string) {
    const saved = await saver.getTuple(threadConfig(threadId));
    if (saved) await saver.put(beforeConfig(threadId), saved.checkpoint, saved.metadata!, {});
  }

  const requireThread = (threadId: string) => {
    if (!threadId?.trim()) throw new Error('threadId must not be empty');
  };

  return {
    /** Creates a `thread` document, which syncs like any other, and returns its id. */
    async createThread(name: string, topicId = ''): Promise<string> {
      const id = crypto.randomUUID();
      await context.storage.write('createDocument', { id, userId: signedInUser(context), contentType: 'thread', name, topicId });
      return id;
    },

    /** Sends a message on a thread and returns the agent's reply, or '' if it stopped to ask the user. */
    async sendMessage(message: string, threadId: string, options: SendOptions = {}): Promise<string> {
      if (!message?.trim()) throw new Error('Message must not be empty');
      requireThread(threadId);
      const controller = (abortController = new AbortController());
      await endCutOff(threadId);
      await tellSaved(threadId);
      if (controller.signal.aborted) return '';
      if (options.canTakeBack) await keepBefore(threadId);
      const input = {
        messages: [
          new HumanMessage({
            content: message.trim(),
            additional_kwargs: options.attachments?.length ? { attachments: options.attachments } : {},
          }),
        ],
      };
      const result = await run(input, threadId, options.tags ?? [], options, controller);
      const reply = await finish(threadId, result, options.onToken);
      if (reply === undefined) throw new Error(NO_REPLY);
      return reply;
    },

    /**
     * Whether the thread's last message was left without an answer, by a failure or a closed page, and if so whether
     * `retry` can go on with it.
     */
    async unanswered(threadId: string): Promise<Unanswered | undefined> {
      if (!threadId?.trim()) return undefined;
      return unanswered(threadId);
    },

    /**
     * Takes `message` back out of a thread, with what was done to answer it, if it is the last one and was left without
     * an answer. Returns true when the thread has nothing else, and leaves it as it is for the caller to delete.
     */
    async takeBack(threadId: string, message: string): Promise<boolean> {
      requireThread(threadId);
      const saved = await saver.getTuple(threadConfig(threadId));
      const messages = (saved?.checkpoint.channel_values.messages ?? []) as BaseMessage[];
      if (!messages.length) return true;
      const at = messages.findLastIndex((candidate) => candidate instanceof HumanMessage);
      if (messages[at]?.content !== message.trim() || !(await unanswered(threadId))?.canRetry) return false;
      if (at === 0) return true;
      const before = await saver.getTuple(beforeConfig(threadId));
      const earlier = (before?.checkpoint.channel_values.messages ?? []) as BaseMessage[];
      // Another device can have gone on with the thread since this one kept it.
      if (earlier.length !== at || earlier.at(-1)!.id !== messages[at - 1]!.id) return false;
      await saver.put(threadConfig(threadId), before!.checkpoint, before!.metadata!, {});
      return false;
    },

    /**
     * Goes on with a message left without an answer from where its run ended, and returns the reply, or '' if it can't.
     * Given `at`, from `unanswered`, it goes on only if nothing has been added to the thread since.
     */
    async retry(threadId: string, options: RunCallbacks & { at?: string } = {}): Promise<string> {
      requireThread(threadId);
      const controller = (abortController = new AbortController());
      const left = await unanswered(threadId);
      if (!left?.canRetry || (options.at && options.at !== left.at) || controller.signal.aborted) return '';
      if (left.applied) await endCutOff(threadId);
      await tellSaved(threadId);
      if (controller.signal.aborted) return '';
      const result = await run(null, threadId, [], options, controller);
      return (await finish(threadId, result, options.onToken)) ?? '';
    },

    /** Answers what the agent stopped to ask, and returns its reply. */
    async resume(threadId: string, value: unknown, options: ResumeOptions = {}): Promise<string> {
      requireThread(threadId);
      const { question } = options;
      const controller = (abortController = new AbortController());
      if (question) {
        const waiting = await waitingOn(threadId);
        if (controller.signal.aborted) return '';
        if (!waiting || canonical(waiting) !== canonical(question)) {
          if (waiting) options.onInterrupt?.(waiting);
          return '';
        }
      } else await stateOf(threadId);
      await tellSaved(threadId);
      if (controller.signal.aborted) return '';
      // Should another page answer it meanwhile, LangGraph gives this answer only to a question of the same step.
      const resume = question?.id ? { [question.id]: value } : value;
      const result = await run(new Command({ resume }), threadId, [], options, controller);
      return (await finish(threadId, result, options.onToken)) ?? '';
    },

    abort() {
      abortController?.abort();
    },

    /**
     * Saves a finished quiz in the thread, after `ask` when it is given. Saving the same quiz again replaces it, as
     * its record and ask keep their ids.
     */
    async recordQuiz(threadId: string, record: QuizRecord, ask?: string): Promise<void> {
      requireThread(threadId);
      await endCutOff(threadId);
      const messages = [
        ...(ask ? [new HumanMessage({ id: `${record.id}-ask`, content: ask })] : []),
        new HumanMessage({ id: record.id, content: '', additional_kwargs: { quizRecord: record } }),
      ];
      await addMessages(threadId, messages);
    },

    /**
     * Keeps in the thread what the user did with a version of a draft, and `savedAs`, the note they saved it as. The
     * model is told with the next message.
     */
    async markDraft(threadId: string, draftId: string, mark: DraftMark, savedAs?: SavedAs): Promise<void> {
      requireThread(threadId);
      const draft = draftsIn(await messagesOf(threadId)).find((candidate) => candidate.id === draftId);
      if (!draft) throw new Error(`No draft ${draftId} in this thread`);
      await endCutOff(threadId);
      await addMessages(threadId, [markMessage(draft, mark, savedAs)]);
    },

    /** What the thread stopped to ask the user, if it is still waiting for the answer. */
    async pendingQuestion(threadId: string): Promise<InterruptPayload | undefined> {
      if (!threadId?.trim()) return undefined;
      return (await cutOffSaving(threadId))?.applied ? undefined : waitingOn(threadId);
    },

    /** A thread's messages, as a screen shows them. */
    async threadHistory(threadId: string): Promise<Message[]> {
      if (!threadId?.trim()) return [];
      try {
        const cut = await cutOffSaving(threadId);
        const messages = cut?.applied ? [...cut.state.messages, ...(outputOf(cut.applied).messages ?? [])] : await messagesOf(threadId);
        return history([...messages, ...(await savedUntold(messages))]);
      } catch {
        return [];
      }
    },
  };
}

export type StudyAgent = ReturnType<typeof createStudyAgent>;

// Compares by content, whatever order its fields were stored in.
const canonical = (given: InterruptPayload | QuizScope) =>
  JSON.stringify(given, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value,
  );

/** A tool's answer with more fields, a list going on the end of the one it has. */
function withMore(answer: string, more: Record<string, unknown>): string {
  const told = JSON.parse(answer) as Record<string, unknown>;
  for (const [field, value] of Object.entries(more)) {
    const has = told[field];
    told[field] = Array.isArray(has) && Array.isArray(value) ? [...has, ...value] : value;
  }
  return JSON.stringify(told);
}

/** The title and text the user gave a change in its review, where they aren't those it showed. */
function editsTo(plan: OperationPlan, given: Record<string, unknown>): Record<string, string> {
  const shown = plan.actions[0]?.payload ?? {};
  return Object.fromEntries(
    ['title', 'content'].flatMap((field) => {
      const value = given[field];
      return typeof value === 'string' && value !== shown[field] ? [[field, value]] : [];
    }),
  );
}

const questionOf = (stop: Interrupt<InterruptPayload> | undefined): InterruptPayload | undefined =>
  stop && { ...stop.value!, id: stop.id };

// The tools that look through the user's content. The first five answer with its text, unless asked for titles only.
const READS_TEXT = new Set(['search_notes', 'get_notes_by_topic', 'get_notes_by_deck', 'get_notes_by_id', 'get_pages']);
const LOOKS = new Set([...READS_TEXT, 'get_topics', 'get_decks', 'get_tags', 'find_related_notes']);

function textIn(tool: string, answer: string): ReadSource[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(answer);
  } catch {
    return [];
  }
  // A search that found only some of the words gives its notes under `results`.
  const entries = (parsed as { results?: unknown } | null)?.results ?? parsed;
  return ([entries].flat() as ({ id?: unknown; title?: unknown; content?: unknown } | null)[]).flatMap((entry) =>
    typeof entry?.id === 'string' && entry.content !== undefined
      ? [{ id: entry.id, title: String(entry.title ?? ''), ...(tool === 'get_pages' ? { page: true as const } : {}) }]
      : [],
  );
}

const sentText = (attachments: MessageAttachment[]): ReadSource[] =>
  attachments.flatMap(({ id, title, contentType, content }) =>
    content && (contentType === 'note' || contentType === 'page') ? [{ id, title, ...(contentType === 'page' ? { page: true as const } : {}) }] : [],
  );

const markOf = (mark: DraftMark): DraftMark => (mark.status === 'saved' ? { status: 'saved', noteId: mark.noteId } : { status: mark.status });

const markMessage = (draft: Draft, mark: DraftMark, savedAs?: SavedAs) =>
  new HumanMessage({
    id: crypto.randomUUID(),
    content: '',
    additional_kwargs: { draftMark: { draftId: draft.id, title: draft.title, ...markOf(mark), ...(savedAs ? { savedAs } : {}) } },
  });

const draftsIn = (messages: BaseMessage[]): Draft[] =>
  history(messages).flatMap((message) => (message.role === 'assistant' ? (message.drafts ?? []) : []));

function draftIds(messages: BaseMessage[]): Set<string> {
  const toolOf = new Map<string, string>();
  const ids = new Set<string>();
  for (const message of messages) {
    if (message instanceof AIMessage) for (const call of message.tool_calls ?? []) if (call.id) toolOf.set(call.id, call.name);
    if (message instanceof ToolMessage && toolOf.get(message.tool_call_id) === 'draft_note' && typeof message.content === 'string') {
      const draft = draftedNote(message.content);
      if (draft) ids.add(draft.id);
    }
  }
  return ids;
}

function draftedSinceAsked(messages: BaseMessage[]): boolean {
  let from = messages.length;
  while (from > 0 && !(messages[from - 1] instanceof HumanMessage && messages[from - 1]!.content)) from--;
  return draftIds(messages.slice(from)).size > 0;
}

function history(messages: BaseMessage[]): Message[] {
  const result: Message[] = [];
  const toolOf = new Map<string, string>();
  let read: ReadSource[] = [];
  let looked = false;
  let seenEarlier = false;
  const add = (sources: ReadSource[]) => {
    for (const source of sources) if (!read.some((seen) => seen.id === source.id)) read.push(source);
  };
  const startAnswer = () => {
    seenEarlier ||= looked || read.length > 0;
    read = [];
    looked = false;
  };
  let drafts: Draft[] = [];
  // Where each version shown is, which a mark applies to.
  const shown = new Map<string, { drafts: Draft[]; index: number; note: DraftedNote }>();
  // Each version's draft, as the id of its first version.
  const origin = new Map<string, string>();
  // Each version an answer replaced before it ended, and the version shown instead.
  const shownInstead = new Map<string, string>();
  const showing = (id: string) => {
    let version = id;
    while (shownInstead.has(version)) version = shownInstead.get(version)!;
    return version;
  };
  for (const message of messages) {
    if (message instanceof ToolMessage) {
      if (typeof message.content !== 'string') continue;
      const started = message.additional_kwargs?.startedQuiz as StartedQuiz | undefined;
      if (started) result.push({ role: 'quiz-started', content: '', ...started });
      const tool = toolOf.get(message.tool_call_id) ?? '';
      if (tool === 'draft_note') {
        const note = draftedNote(message.content);
        if (!note) continue;
        if (note.replaces) note.replaces = showing(note.replaces);
        const first = note.replaces ? (origin.get(note.replaces) ?? note.replaces) : note.id;
        origin.set(note.id, first);
        // An answer shows the last version it made of each draft, in the place of the first.
        const index = drafts.findIndex((draft) => origin.get(draft.id) === first);
        const at = index === -1 ? drafts.length : index;
        const earlier = drafts[index];
        if (earlier) {
          shown.delete(earlier.id);
          shownInstead.set(earlier.id, note.id);
          if (earlier.replaces) note.replaces = earlier.replaces;
          else delete note.replaces;
        }
        drafts[at] = { ...note, status: 'drafted' };
        shown.set(note.id, { drafts, index: at, note });
      }
      if (LOOKS.has(tool) && !message.content.startsWith('Tool error:')) looked = true;
      if (READS_TEXT.has(tool)) add(textIn(tool, message.content));
    } else if (message instanceof HumanMessage) {
      const kwargs = message.additional_kwargs ?? {};
      const mark = kwargs.draftMark as ({ draftId: string } & DraftMark) | undefined;
      if (mark) {
        const where = shown.get(mark.draftId);
        if (where) where.drafts[where.index] = { ...where.note, ...markOf(mark) };
        continue;
      }
      if (kwargs.quizRecord) {
        const record = kwargs.quizRecord as QuizRecord;
        for (const earlier of result) {
          if (earlier.role === 'quiz-started' && canonical(earlier.scope) === canonical(record.scope)) earlier.finished = true;
        }
        result.push({ role: 'quiz-summary', content: '', record });
        continue;
      }
      const quiz = kwargs.quizResult as
        | { question: string; choices: string[]; correctAnswer: string; userAnswer: string; index: number; total: number }
        | undefined;
      if (quiz) {
        result.push({
          role: 'quiz-result',
          content: '',
          question: { question: quiz.question, choices: quiz.choices },
          correctAnswer: quiz.correctAnswer,
          userAnswer: quiz.userAnswer,
          index: quiz.index,
          total: quiz.total,
        });
        continue;
      }
      const operation = kwargs.operationResult as
        | {
            plan: OperationPlan;
            proposed?: OperationPlan;
            approved: boolean;
            index?: number;
            total?: number;
            batch?: string;
            failed?: boolean;
            unchanged?: boolean;
          }
        | undefined;
      if (operation) {
        result.push({
          role: 'operation-result',
          content: '',
          plan: operation.plan,
          ...(operation.proposed ? { proposed: operation.proposed } : {}),
          approved: operation.approved,
          index: operation.index ?? 0,
          total: operation.total ?? 1,
          ...(operation.batch ? { batch: operation.batch } : {}),
          ...(operation.failed ? { failed: true } : {}),
          ...(operation.unchanged ? { unchanged: true } : {}),
        });
        continue;
      }
      const clarification = kwargs.clarificationResult as { question: string; answer: string } | undefined;
      if (clarification) {
        result.push({ role: 'clarification-result', content: '', ...clarification });
        continue;
      }
      if (message.content) {
        startAnswer();
        add(sentText((kwargs.attachments ?? kwargs.mentions ?? []) as MessageAttachment[]));
        drafts = [];
        result.push({
          role: 'user',
          content: message.content as string,
          attachments: kwargs.attachments as MessageAttachment[] | undefined,
        });
      }
    } else if (message instanceof AIMessage) {
      const calls = message.tool_calls ?? [];
      for (const call of calls) if (call.id) toolOf.set(call.id, call.name);
      // Threads from before the quiz nodes kept each answer as an ask_quiz_question call and its tool message.
      const oldQuiz = calls.find((call) => call.name === 'ask_quiz_question');
      if (oldQuiz) {
        const answer = messages.find((m) => m instanceof ToolMessage && m.tool_call_id === oldQuiz.id) as ToolMessage | undefined;
        if (answer) {
          const args = oldQuiz.args as { question: string; choices: string[]; correctAnswer: string; index: number; total: number };
          result.push({
            role: 'quiz-result',
            content: '',
            question: { question: args.question, choices: args.choices },
            correctAnswer: args.correctAnswer,
            userAnswer: answer.content as string,
            index: args.index,
            total: args.total,
          });
        }
        continue;
      }
      if (!calls.length) {
        result.push({
          role: 'assistant',
          content: message.content as string,
          ...(read.length ? { read } : {}),
          ...(!read.length && looked ? { looked: true as const } : {}),
          ...(seenEarlier ? { seenEarlier: true as const } : {}),
          ...(drafts.length ? { drafts } : {}),
        });
        startAnswer();
        drafts = [];
      }
    }
  }
  return result;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

import type { ContentDocument } from '@memorylab/core';

import type { AgentContext } from './context';
import { ownDocument } from './context';
import { deckTitled, fieldsChanged, linksChecked, tagsChanged, titleOf, type NoteChange } from './tools/effects';
import { newContent } from './tools/noteText';
import type { OperationPlan } from './types';

// The review names at most this many notes, and counts the rest.
const PREVIEWED = 5;

/**
 * What the review card shows for a write tool call, from the user's own documents only. `context` reads them as the
 * turn's earlier changes would leave them. The user knows a note as it is now, which `saved` reads.
 */
export async function operationPlan(
  context: AgentContext,
  saved: AgentContext,
  name: string,
  args: Record<string, unknown>,
): Promise<OperationPlan> {
  const ownNote = (id: unknown) => ownDocument(context, String(id), 'note');
  const known = async (id: unknown) => (await ownDocument(saved, String(id), 'note')) ?? (await ownNote(id));
  const shownTitle = (note: ContentDocument | undefined) => (note ? titleOf(note) || 'Untitled note' : 'A note that wasn’t found');
  const deckTitleOf = async (id: unknown) => (await deckTitled(context, id)) ?? 'A deck that wasn’t found';

  /**
   * Every note the call names, as the user can only approve what the review shows, with those it leaves as they are
   * marked, and the ones it changes.
   */
  async function reviewed(noteIds: string[], changes: (note: ContentDocument) => boolean, withDeck = false) {
    const changed: { id: string; title: string; topicId?: unknown }[] = [];
    const list = [];
    for (const id of new Set(noteIds)) {
      const note = await ownNote(id);
      const deckTitle = withDeck ? await deckTitled(context, note?.topicId) : undefined;
      const now = await known(id);
      const title = shownTitle(now);
      const stays = now !== undefined && (!note || !changes(note));
      if (note && !stays) changed.push({ id, title, topicId: note.topicId });
      list.push({
        title,
        ...(deckTitle ? { deckTitle } : {}),
        ...(stays ? { stays } : {}),
      });
    }
    const remaining = changed.length - PREVIEWED;
    const label =
      changed
        .slice(0, PREVIEWED)
        .map((note) => note.title)
        .join(', ') + (remaining > 0 ? ` ...and ${remaining} more` : '');
    return { changed, list, label };
  }

  const withBefore = (before: Record<string, unknown>) => (Object.keys(before).length > 0 ? { before } : {});

  switch (name) {
    case 'create_note': {
      const title = args.title as string;
      // The note goes in the deck its id names, whatever title the model gave it.
      const deckTitle = args.deckId ? await deckTitleOf(args.deckId) : undefined;
      const { content } = await linksChecked(context, args.content as string);
      return {
        description: `Create note: "${title}" ${deckTitle ? `in "${deckTitle}"` : 'in no deck'}`,
        actions: [
          {
            type: 'create_note',
            label: title,
            payload: {
              title,
              content,
              ...(deckTitle ? { deckTitle } : {}),
              ...(args.deckId ? { deckId: args.deckId } : {}),
              ...(args.tags ? { tags: [...new Set(args.tags as string[])] } : {}),
            },
          },
        ],
      };
    }
    case 'delete_note':
    case 'archive_note': {
      // The tool acts on the id, so the review names the note the id is, not the title the model gave.
      const note = await ownNote(args.id);
      const now = await known(args.id);
      const label = shownTitle(now);
      const verb = name === 'delete_note' ? 'Delete' : 'Archive';
      return {
        description: `${verb} note: "${label}"`,
        actions: [{ type: name, label, payload: { id: args.id, title: label, ...(name === 'archive_note' && note?.isArchived === true ? { stays: true } : {}) }, ...withBefore(name === 'delete_note' && now?.content ? { content: now.content } : {}) }],
      };
    }
    case 'update_note': {
      const note = await ownNote(args.id);
      const now = await known(args.id);
      const currentTitle = now?.title as string | undefined;
      const payload: Record<string, unknown> = { id: args.id };
      const before: Record<string, unknown> = {};
      if (currentTitle) payload.noteTitle = currentTitle;
      if (args.title !== undefined && args.title !== note?.title) {
        payload.title = args.title;
        before.title = currentTitle ?? '';
      }
      if ((args.replace || args.add) && note?.content !== now?.content) throw new Error('The note was edited as this was worked out. Propose it again.');
      const given = newContent(note, args);
      const content = given === undefined ? undefined : (await linksChecked(context, given, note?.content)).content;
      if (content !== undefined && content !== note?.content) {
        payload.content = content;
        if (now?.content) before.content = now.content;
      }
      // The title the user knows is then a rename too, and not the title left alone.
      const renamedEarlier = note !== undefined && titleOf(note) !== (currentTitle ?? '');
      if (renamedEarlier && (payload.title !== undefined || payload.content !== undefined)) payload.renamedEarlier = true;
      const { added, removed } = note ? tagsChanged(note, args) : { added: [], removed: [] };
      if (added.length) payload.addTags = added;
      if (removed.length) payload.removeTags = removed;
      return {
        description: 'Update note',
        actions: [{ type: 'update_note', label: shownTitle(now), payload, ...withBefore(before) }],
      };
    }
    case 'move_note': {
      const noteIds = args.noteIds as string[];
      const { changed, list, label } = await reviewed(noteIds, (note) => note.topicId !== args.deckId, true);
      const deckTitle = await deckTitleOf(args.deckId);
      const before: Record<string, unknown> = {};
      const fromDeck = await deckTitled(context, changed[0]?.topicId);
      if (fromDeck) before.deckTitle = fromDeck;
      const count = changed.length;
      return {
        description: `Move ${count} note${count !== 1 ? 's' : ''} to deck "${deckTitle}"`,
        actions: [{ type: 'move_note', label, payload: { notes: label, list, deckTitle, count, noteIds: changed.map((note) => note.id) }, ...withBefore(before) }],
      };
    }
    case 'bulk_update_notes': {
      const noteIds = args.noteIds as string[];
      const { changed, list, label } = await reviewed(noteIds, (note) => Object.keys(fieldsChanged(note, args as NoteChange)).length > 0);
      const count = changed.length;
      const payload: Record<string, unknown> = { count, list, noteIds: changed.map((note) => note.id) };
      if (label) payload.notes = label;
      const changes: string[] = [];
      if (args.addTags) {
        payload.addTags = args.addTags;
        changes.push(`add tags: ${(args.addTags as string[]).join(', ')}`);
      }
      if (args.removeTags) {
        payload.removeTags = args.removeTags;
        changes.push(`remove tags: ${(args.removeTags as string[]).join(', ')}`);
      }
      if (args.isArchived !== undefined) {
        payload.isArchived = args.isArchived;
        changes.push(args.isArchived ? 'archive' : 'unarchive');
      }
      return {
        description: `${changes.join('; ')} — ${count} note${count !== 1 ? 's' : ''}`,
        actions: [{ type: 'bulk_update_notes', label, payload }],
      };
    }
    case 'create_topic': {
      const title = args.title as string;
      return { description: `Create topic: "${title}"`, actions: [{ type: 'create_topic', label: title, payload: { title } }] };
    }
    case 'create_deck': {
      const title = args.title as string;
      const topicTitle =
        ((await ownDocument(context, String(args.topicId), 'topic'))?.title as string | undefined) ??
        'A topic that wasn’t found';
      return {
        description: `Create deck: "${title}"`,
        actions: [
          {
            type: 'create_deck',
            label: title,
            payload: {
              title,
              topicId: args.topicId,
              topicTitle,
              ...(args.description !== undefined ? { description: args.description } : {}),
            },
          },
        ],
      };
    }
    default:
      return { description: name, actions: [] };
  }
}

/** The arguments that make only what the plan shows: the fields that differ, and the notes it doesn't leave as they are. */
export function argsShown(name: string, args: Record<string, unknown>, plan: OperationPlan): Record<string, unknown> {
  const payload = plan.actions[0]?.payload ?? {};
  if (name === 'move_note' || name === 'bulk_update_notes') return { ...args, noteIds: payload.noteIds };
  if (name !== 'update_note') return args;
  const shown = ['title', 'content', 'addTags', 'removeTags'].filter((field) => payload[field] !== undefined);
  return { id: args.id, ...Object.fromEntries(shown.map((field) => [field, payload[field]])) };
}

/**
 * What to tell the model of the notes a move or a change to several named and `made` left out, as they are now: those
 * already so, those not found, and those the review said it would leave as they were.
 */
export async function leftOut(context: AgentContext, name: string, args: Record<string, unknown>, made: Record<string, unknown>) {
  const same = name === 'move_note' ? 'alreadyThere' : name === 'bulk_update_notes' ? 'alreadySo' : undefined;
  if (!same) return {};
  const told: Record<string, string[]> = {};
  for (const id of new Set(args.noteIds as string[])) {
    if ((made.noteIds as string[]).includes(id)) continue;
    const note = await ownDocument(context, id, 'note');
    const would = note && (name === 'move_note' ? note.topicId !== args.deckId : Object.keys(fieldsChanged(note, args as NoteChange)).length > 0);
    (told[!note ? 'notFound' : would ? 'leftAsTheyWere' : same] ??= []).push(note ? String(note.title) : id);
  }
  return told;
}

/** The plan with the number of notes a move or a change to several made, when fewer than it showed. */
export function planMade(plan: OperationPlan, answer: string): OperationPlan {
  const [action, ...others] = plan.actions;
  if (action?.type !== 'move_note' && action?.type !== 'bulk_update_notes') return plan;
  const { moved, updated } = JSON.parse(answer) as { moved?: number; updated?: number };
  const count = moved ?? updated;
  if (count === action.payload?.count) return plan;
  return { ...plan, actions: [{ ...action, payload: { ...action.payload, count, notes: undefined } }, ...others] };
}

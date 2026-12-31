import type { ContentDocument } from '@memorylab/core';

import type { AgentContext } from './context';
import { ownDocument } from './context';
import type { OperationPlan } from './types';

// The review names at most this many notes, and counts the rest.
const PREVIEWED = 5;

/** What the review card shows for a write tool call, from the user's own documents only. */
export async function operationPlan(
  context: AgentContext,
  name: string,
  args: Record<string, unknown>,
): Promise<OperationPlan> {
  const own = (id: unknown) => ownDocument(context, String(id));

  async function notesLabel(noteIds: string[]) {
    const previews = (await Promise.all(noteIds.slice(0, PREVIEWED).map(own))).filter(
      (doc): doc is ContentDocument => !!doc,
    );
    const remaining = noteIds.length - previews.length;
    const label = previews.map((doc) => doc.title as string).join(', ') + (remaining > 0 ? ` ...and ${remaining} more` : '');
    return { previews, label };
  }

  // Every note, as the user can only approve what the review shows.
  async function listed(noteIds: string[], movingTo?: string) {
    return Promise.all(
      noteIds.map(async (id) => {
        const note = await own(id);
        const deckTitle = movingTo ? await currentDeckTitle(note) : undefined;
        return {
          title: (note?.title as string | undefined) ?? `Note ${id} (not found)`,
          ...(deckTitle ? { deckTitle } : {}),
          ...(movingTo && note?.topicId === movingTo ? { stays: true } : {}),
        };
      }),
    );
  }

  async function currentDeckTitle(note: ContentDocument | undefined) {
    if (!note?.topicId) return undefined;
    const deck = await own(note.topicId);
    return deck?.contentType === 'deck' ? (deck.title as string) : undefined;
  }

  const withBefore = (before: Record<string, unknown>) => (Object.keys(before).length > 0 ? { before } : {});

  switch (name) {
    case 'create_note': {
      const title = args.title as string;
      // The note goes in the deck its id names, whatever title the model gave it.
      const deckTitle = args.deckId
        ? (((await ownDocument(context, String(args.deckId), 'deck'))?.title as string | undefined) ??
          `Deck ${args.deckId} (not found)`)
        : undefined;
      return {
        description: `Create note: "${title}"`,
        actions: [
          {
            type: 'create_note',
            label: title,
            payload: {
              title,
              content: args.content,
              ...(deckTitle ? { deckTitle } : {}),
              ...(args.deckId ? { deckId: args.deckId } : {}),
              ...(args.tags ? { tags: args.tags } : {}),
            },
          },
        ],
      };
    }
    case 'delete_note':
    case 'archive_note': {
      // The tool acts on the id, so the review names the note the id is, not the title the model gave.
      const note = await ownDocument(context, String(args.id), 'note');
      const label = (note?.title as string | undefined) ?? `Note ${args.id} (not found)`;
      const verb = name === 'delete_note' ? 'Delete' : 'Archive';
      return {
        description: `${verb} note: "${label}"`,
        actions: [{ type: name, label, payload: { id: args.id, title: label }, ...withBefore(name === 'delete_note' && note?.content ? { content: note.content } : {}) }],
      };
    }
    case 'update_note': {
      const note = await own(args.id);
      const currentTitle = note?.title as string | undefined;
      const payload: Record<string, unknown> = { id: args.id };
      const before: Record<string, unknown> = {};
      if (currentTitle) payload.noteTitle = currentTitle;
      if (args.title !== undefined) {
        payload.title = args.title;
        before.title = currentTitle ?? '';
      }
      if (args.content !== undefined) {
        payload.content = args.content;
        if (note?.content) before.content = note.content;
      }
      if (args.addTags) payload.addTags = args.addTags;
      if (args.removeTags) payload.removeTags = args.removeTags;
      return {
        description: 'Update note',
        actions: [{ type: 'update_note', label: currentTitle ?? `Note ${args.id}`, payload, ...withBefore(before) }],
      };
    }
    case 'move_note': {
      const noteIds = args.noteIds as string[];
      const { previews, label } = await notesLabel(noteIds);
      const deckTitle = ((await own(args.deckId))?.title as string | undefined) ?? (args.deckId as string);
      const before: Record<string, unknown> = {};
      const fromDeck = await currentDeckTitle(previews[0]);
      if (fromDeck) before.deckTitle = fromDeck;
      const count = noteIds.length;
      return {
        description: `Move ${count} note${count !== 1 ? 's' : ''} to deck "${deckTitle}"`,
        actions: [{ type: 'move_note', label, payload: { notes: label, list: await listed(noteIds, String(args.deckId)), deckTitle, count }, ...withBefore(before) }],
      };
    }
    case 'bulk_update_notes': {
      const noteIds = args.noteIds as string[];
      const { label } = await notesLabel(noteIds);
      const payload: Record<string, unknown> = { count: noteIds.length, list: await listed(noteIds) };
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
      const count = noteIds.length;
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
        `Topic ${args.topicId} (not found)`;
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

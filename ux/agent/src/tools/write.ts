import type { AgentContext } from '../context';
import { NotADeckError, NotATopicError, NoteNotFoundError, ownDocument, signedInUser } from '../context';
import { boolean, defineTool, string, strings } from './define';

const BULK_LIMIT = 500;

const tagGuidance =
  "use existing tags from get_tags when drafting autonomously; use the user's exact wording when they explicitly name a tag";

function changedTags(current: string[], add?: string[], remove?: string[]) {
  const added = add?.length ? [...new Set([...current, ...add])] : current;
  return remove?.length ? added.filter((tag) => !remove.includes(tag)) : added;
}

/** The tools that change the user's notes, decks and topics, which the graph runs only once the user approves. */
export function writeTools(context: AgentContext) {
  const { storage } = context;

  const createNote = defineTool<{ title: string; content: string; deckId?: string; deckTitle?: string; tags?: string[] }>(
    'create_note',
    'Create a new note. Shows a review to the user before writing. ' +
      'Pass a deckId from get_decks or from a preceding create_deck call.',
    {
      type: 'object',
      properties: {
        title: string('Concise noun phrase naming the concept, max 10 words'),
        content: string('Dense, self-contained note content'),
        deckId: string('Deck id to file the note under'),
        deckTitle: string("Deck title, for reference — the review card shows the title of the deck deckId names"),
        tags: strings(`Tag strings to attach — ${tagGuidance}`),
      },
      required: ['title', 'content'],
    },
    async ({ title, content, deckId, tags }) => {
      if (deckId !== undefined && !(await ownDocument(context, deckId, 'deck'))) throw new NotADeckError(deckId);
      const id = crypto.randomUUID();
      await storage.write('createNote', signedInUser(context), id, {
        title,
        content,
        tags: tags ?? [],
        topicId: deckId ?? null,
        isArchived: false,
      });
      return JSON.stringify({ id, title });
    },
  );

  const updateNote = defineTool<{ id: string; title?: string; content?: string; addTags?: string[]; removeTags?: string[] }>(
    'update_note',
    "Update an existing note's title, content, or tags. " +
      'Use addTags/removeTags for tag changes — no need to know existing tags upfront. ' +
      'To move a note to a different deck, use move_note instead. ' +
      'Shows a review to the user before writing.',
    {
      type: 'object',
      properties: {
        id: string('Note id'),
        title: string('New title, omit to leave unchanged'),
        content: string('New content, omit to leave unchanged'),
        addTags: strings(`Tags to add — ${tagGuidance}`),
        removeTags: strings('Tags to remove'),
      },
      required: ['id'],
    },
    async ({ id, title, content, addTags, removeTags }) => {
      const doc = await ownDocument(context, id, 'note');
      if (!doc) throw new NoteNotFoundError(id);
      const changes: Record<string, unknown> = {};
      if (title !== undefined) changes.title = title;
      if (content !== undefined) changes.content = content;
      if (addTags?.length || removeTags?.length) changes.tags = changedTags(doc.tags ?? [], addTags, removeTags);
      await storage.write('updateDocument', doc.userId, id, changes);
      return 'Note updated.';
    },
  );

  const moveNote = defineTool<{ noteIds: string[]; deckId: string }>(
    'move_note',
    'Move one or more notes to a deck. ' +
      'Required pre-condition: confirm deckId is a valid deck via get_decks before calling — do not assume or infer deck IDs. ' +
      'If the deck cannot be confirmed, do not proceed — explain to the user and ask for the correct deck.',
    {
      type: 'object',
      properties: {
        noteIds: strings('IDs of the notes to move'),
        deckId: string('ID of the destination deck, confirmed via get_decks'),
      },
      required: ['noteIds', 'deckId'],
    },
    async ({ noteIds, deckId }) => {
      if (!(await ownDocument(context, deckId, 'deck'))) throw new NotADeckError(deckId);
      let moved = 0;
      let skipped = 0;
      for (const id of noteIds) {
        const doc = await ownDocument(context, id, 'note');
        if (!doc || doc.topicId === deckId) {
          skipped++;
          continue;
        }
        await storage.write('updateDocument', doc.userId, id, { topicId: deckId });
        moved++;
      }
      return JSON.stringify({ moved, skipped });
    },
  );

  const bulkUpdateNotes = defineTool<{ noteIds: string[]; addTags?: string[]; removeTags?: string[]; isArchived?: boolean }>(
    'bulk_update_notes',
    'Update multiple notes at once: add or remove tags, or bulk archive/unarchive. ' +
      'Use this only when two or more notes need the same change. ' +
      'To move notes to a different deck, use move_note instead. ' +
      'For a single note, use update_note instead. ' +
      'Notes already matching the target state are skipped automatically. ' +
      'At least one of addTags, removeTags, or isArchived must be provided.',
    {
      type: 'object',
      properties: {
        noteIds: { ...strings(`IDs of notes to update, at most ${BULK_LIMIT}`), maxItems: BULK_LIMIT },
        addTags: strings('Tags to add to all notes'),
        removeTags: strings('Tags to remove from all notes'),
        isArchived: boolean('Set archived state for all notes'),
      },
      required: ['noteIds'],
    },
    async ({ noteIds, addTags, removeTags, isArchived }) => {
      let updated = 0;
      let skipped = 0;
      for (const id of noteIds) {
        const doc = await ownDocument(context, id, 'note');
        if (!doc) {
          skipped++;
          continue;
        }
        const changes: Record<string, unknown> = {};
        if (isArchived !== undefined && (doc.isArchived === true) !== isArchived) changes.isArchived = isArchived;
        const current: string[] = doc.tags ?? [];
        const tags = changedTags(current, addTags, removeTags);
        if (tags.length !== current.length || tags.some((tag, i) => tag !== current[i])) changes.tags = tags;
        if (Object.keys(changes).length === 0) {
          skipped++;
          continue;
        }
        await storage.write('updateDocument', doc.userId, id, changes);
        updated++;
      }
      return JSON.stringify({ updated, skipped });
    },
  );

  const noteTitle = {
    type: 'object' as const,
    properties: { id: string('Note id'), title: string('Note title for display in the review card') },
    required: ['id'],
  };

  const archiveNote = defineTool<{ id: string; title?: string }>(
    'archive_note',
    'Archive a note (soft delete, recoverable). Shows a review to the user before writing.',
    noteTitle,
    async ({ id }) => {
      const doc = await ownDocument(context, id, 'note');
      if (!doc) return `Note not found: id="${id}"`;
      await storage.write('archiveNote', doc.userId, id);
      return 'Note archived.';
    },
  );

  const deleteNote = defineTool<{ id: string; title?: string }>(
    'delete_note',
    'Permanently delete a note. Shows a review to the user before writing.',
    noteTitle,
    async ({ id }) => {
      const doc = await ownDocument(context, id, 'note');
      if (!doc) return `Note not found: id="${id}"`;
      await storage.write('deleteDocument', doc.userId, id);
      return 'Note deleted.';
    },
  );

  const createTopic = defineTool<{ title: string }>(
    'create_topic',
    'Create a new topic and return its id. Use the returned id in a subsequent create_deck call to create a deck inside this topic.',
    { type: 'object', properties: { title: string('The topic title') }, required: ['title'] },
    async ({ title }) => {
      const id = crypto.randomUUID();
      await storage.write('createDocument', { id, userId: signedInUser(context), contentType: 'topic', title });
      return JSON.stringify({ id, title });
    },
  );

  const createDeck = defineTool<{ title: string; topicId: string; description?: string }>(
    'create_deck',
    'Create a new deck within a topic. Returns its id for use in subsequent create_note or bulk_update_notes calls.',
    {
      type: 'object',
      properties: {
        title: string('Deck title'),
        topicId: string('Id of the topic this deck belongs to'),
        description: string('Optional short description of what this deck covers'),
      },
      required: ['title', 'topicId'],
    },
    async ({ title, topicId, description }) => {
      if (!(await ownDocument(context, topicId, 'topic'))) throw new NotATopicError(topicId);
      const id = crypto.randomUUID();
      await storage.write('createDocument', {
        id,
        userId: signedInUser(context),
        contentType: 'deck',
        title,
        topicId,
        description: description ?? null,
      });
      return JSON.stringify({ id, title });
    },
  );

  return [createNote, updateNote, moveNote, bulkUpdateNotes, archiveNote, deleteNote, createTopic, createDeck];
}

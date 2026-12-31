import type { ContentDocument } from '@memorylab/core';

import type { AgentContext } from '../context';
import { NotADeckError, NotATopicError, NoteNotFoundError, ownDocument, signedInUser } from '../context';
import { boolean, defineTool, idOrNull, string, stringOrNull, strings } from './define';
import {
  additionRefused,
  deckForModel,
  deckTaken,
  deckTitled,
  fieldsChanged,
  linksChecked,
  newContent,
  tagsOf,
  titleOf,
  wrongDeck,
  type Addition,
  type NoteChange,
} from './effects';

const BULK_LIMIT = 500;

const tagGuidance =
  "use existing tags from get_tags when drafting autonomously; use the user's exact wording when they explicitly name a tag";

const named = (field: string, notes: string[]) => (notes.length ? { [field]: notes } : {});

const linksToNoNote = (titles: string[]) => (titles.length ? { linksToNoNote: titles } : {});

/** The tools that change the user's notes, decks and topics, which the graph runs only once the user approves. */
export function writeTools(context: AgentContext) {
  const { storage } = context;

  /** Makes each note's changes, and names the notes it left as they were and the ids of those not found. */
  async function forEachNote(noteIds: string[], changesTo: (note: ContentDocument) => Record<string, unknown>) {
    let changed = 0;
    const same: string[] = [];
    const notFound: string[] = [];
    for (const id of new Set(noteIds)) {
      const doc = await ownDocument(context, id, 'note');
      const changes = doc && changesTo(doc);
      if (!doc) notFound.push(id);
      else if (Object.keys(changes!).length === 0) same.push(titleOf(doc));
      else {
        await storage.write('updateDocument', doc.userId, id, changes!);
        changed++;
      }
    }
    return { changed, same, notFound };
  }

  const createNote = defineTool<{ title: string; content: string; deckId: string | null; deckTitle: string | null; tags?: string[] }>(
    'create_note',
    'Create a new note. Shows a review to the user before writing. ' +
      'When the user names a deck, call get_decks first and pass its id as deckId. ' +
      'The result says which deck the note is in, if any: tell the user that, not what they asked for.',
    {
      type: 'object',
      properties: {
        title: string('Concise noun phrase naming the concept, max 10 words'),
        content: string('Dense, self-contained note content'),
        deckId: idOrNull(
          'Id of the deck to file the note in, from get_decks or a preceding create_deck call. ' +
            "null puts the note in no deck: for when the user wants none, or named none and none is on the note's subject",
        ),
        deckTitle: stringOrNull(
          'What the user asked to put the note in, in their words, whether or not it is a deck: "Biology" for "add a note on cells to Biology". ' +
            'null if they named nothing',
        ),
        tags: strings(`Tag strings to attach — ${tagGuidance}`),
      },
      required: ['title', 'content', 'deckId', 'deckTitle'],
    },
    async ({ title, content, deckId, tags = [] }) => {
      const deck = await deckTitled(context, deckId);
      if (deckId !== null && deck === undefined) throw new NotADeckError(deckId);
      const id = crypto.randomUUID();
      const links = await linksChecked(context, content);
      const own = [...new Set(tags)];
      await storage.write('createNote', signedInUser(context), id, {
        title,
        content: links.content,
        tags: own,
        topicId: deckId,
        isArchived: false,
      });
      return JSON.stringify({ id, title, deck: deckForModel(deck), tags: own, ...linksToNoNote(links.toNoNote) });
    },
    ({ deckId, deckTitle }) => wrongDeck(context, deckId, deckTitle),
  );

  const updateNote = defineTool<Omit<NoteChange, 'isArchived'> & { id: string; add?: Addition }>(
    'update_note',
    "Update an existing note's title, content, or tags. " +
      "To add to a note's text, use add: it keeps the rest of the note, however long. " +
      'Use addTags/removeTags for tag changes — no need to know existing tags upfront. ' +
      'To move a note to a different deck, use move_note instead. ' +
      'Shows a review to the user before writing.',
    {
      type: 'object',
      properties: {
        id: string('Note id'),
        title: string('New title, omit to leave unchanged'),
        content: string(
          "The note's whole new text, for changes that add can't make. It replaces all of the note, so read it with get_notes_by_id first. Omit to leave unchanged",
        ),
        add: {
          type: 'object',
          description: 'Text to add to the note, which keeps all it has. Not with content',
          properties: {
            text: string('Only the new text, in markdown'),
            after: string('Words copied exactly from the note, which the new text goes right after. Omit to add at the end'),
          },
          required: ['text'],
          additionalProperties: false,
        },
        addTags: strings(`Tags to add — ${tagGuidance}`),
        removeTags: strings('Tags to remove'),
      },
      required: ['id'],
    },
    async ({ id, content: whole, add, ...change }) => {
      const doc = await ownDocument(context, id, 'note');
      if (!doc) throw new NoteNotFoundError(id);
      const content = newContent(doc, { content: whole, add });
      const links = content === undefined ? undefined : await linksChecked(context, content, doc.content);
      const changes = fieldsChanged(doc, { ...change, content: links?.content });
      if (Object.keys(changes).length > 0) await storage.write('updateDocument', doc.userId, id, changes);
      const note = { ...doc, ...changes } as typeof doc;
      return JSON.stringify({
        title: titleOf(note),
        changed: Object.keys(changes),
        deck: deckForModel(await deckTitled(context, note.topicId)),
        tags: tagsOf(note),
        ...linksToNoNote(links?.toNoNote ?? []),
      });
    },
    async ({ id, content, add }) => {
      if (!add) return undefined;
      if (content !== undefined) return "Give add or content, not both: content already has the note's whole new text.";
      const doc = await ownDocument(context, id, 'note');
      return doc ? additionRefused(String(doc.content ?? ''), add) : new NoteNotFoundError(id).message;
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
      const deck = await deckTitled(context, deckId);
      if (deck === undefined) throw new NotADeckError(deckId);
      const { changed, same, notFound } = await forEachNote(noteIds, (doc) => (doc.topicId === deckId ? {} : { topicId: deckId }));
      return JSON.stringify({ deck, moved: changed, ...named('alreadyThere', same), ...named('notFound', notFound) });
    },
  );

  const bulkUpdateNotes = defineTool<Pick<NoteChange, 'addTags' | 'removeTags' | 'isArchived'> & { noteIds: string[] }>(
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
    async ({ noteIds, ...change }) => {
      const { changed, same, notFound } = await forEachNote(noteIds, (doc) => fieldsChanged(doc, change));
      return JSON.stringify({ updated: changed, ...named('alreadySo', same), ...named('notFound', notFound) });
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
      if (doc.isArchived === true) return `The note "${titleOf(doc)}" was archived already.`;
      await storage.write('archiveNote', doc.userId, id);
      return JSON.stringify({ title: titleOf(doc), archived: true });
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
      return JSON.stringify({ title: titleOf(doc), deleted: true });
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

  const createDeck = defineTool<{ title: string; topicId: string; description?: string; second?: boolean }>(
    'create_deck',
    'Create a new deck within a topic. When the user has a deck by that name already, use it instead, ' +
      'unless they ask for a second or another deck: then create it, with second set to true. Returns its id for use in subsequent create_note or bulk_update_notes calls.',
    {
      type: 'object',
      properties: {
        title: string('Deck title'),
        topicId: string('Id of the topic this deck belongs to'),
        description: string('Optional short description of what this deck covers'),
        second: boolean('true only when the user asked for another deck with the name of one they have'),
      },
      required: ['title', 'topicId'],
    },
    async ({ title, topicId, description, second }) => {
      // One can come from another device while the review waits.
      const taken = second ? undefined : await deckTaken(context, title);
      if (taken) throw new Error(taken);
      const topic = await ownDocument(context, topicId, 'topic');
      if (!topic) throw new NotATopicError(topicId);
      const id = crypto.randomUUID();
      await storage.write('createDocument', {
        id,
        userId: signedInUser(context),
        contentType: 'deck',
        title,
        topicId,
        description: description ?? null,
      });
      return JSON.stringify({ id, title, topic: titleOf(topic) });
    },
    async ({ title, second }) => (second ? undefined : deckTaken(context, title)),
  );

  return [createNote, updateNote, moveNote, bulkUpdateNotes, archiveNote, deleteNote, createTopic, createDeck];
}

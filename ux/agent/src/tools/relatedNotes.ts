import {
  buildRecallPrompt,
  buildRerankPrompt,
  MAX_POOL,
  parseModelJson,
  RECALL_MAX,
  RELATION_TYPES,
  resolveIndices,
  stripNoteLinks,
  validateAndFilter,
  type ContentDocument,
  type NoteWithContent,
  type RelateResult,
  type RelationType,
} from '@memorylab/core';

import type { AgentContext } from '../context';
import { ownDocument } from '../context';
import { defineTool } from './define';

const withContent = (doc: ContentDocument): NoteWithContent => ({
  id: doc.id,
  title: doc.title,
  content: stripNoteLinks(String(doc.content ?? '')),
});

/** Finds notes related to the anchors with the relate presets: a recall over titles, then a rerank over content. */
export async function findRelatedNotes(
  context: AgentContext,
  anchorIds: string[],
  relationTypes?: RelationType[],
  signal?: AbortSignal,
): Promise<RelateResult> {
  const none = { matches: [], filteredOut: 0 };
  const userId = context.userId();
  if (!userId) return none;

  const anchors = (await Promise.all(anchorIds.map((id) => ownDocument(context, id, 'note'))))
    .filter((doc): doc is ContentDocument => !!doc)
    .map(withContent);
  if (!anchors.length) return none;

  // Archived notes are never suggested.
  const notes = await context.storage.read('allNotes', userId);
  const anchored = new Set(anchors.map((anchor) => anchor.id));
  const pool = notes
    .filter((doc) => !anchored.has(doc.id))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .slice(0, MAX_POOL)
    .map((doc) => ({ id: doc.id, title: doc.title }));
  if (!pool.length) return none;

  const recalled = await context.ai.complete(
    {
      messages: [{ role: 'user', content: buildRecallPrompt(anchors, pool, relationTypes) }],
      preset: 'relate-recall',
    },
    signal,
  );
  const survivors = resolveIndices((parseModelJson(recalled) as { indices?: unknown })?.indices, pool, RECALL_MAX);
  const byId = new Map(notes.map((doc) => [doc.id, doc]));
  const survivorNotes = survivors.flatMap((survivor) => {
    const doc = byId.get(survivor.id);
    return doc ? [withContent(doc)] : [];
  });
  if (!survivorNotes.length) return none;

  const reranked = await context.ai.complete(
    {
      messages: [{ role: 'user', content: buildRerankPrompt(anchors, survivorNotes) }],
      preset: 'relate-rerank',
    },
    signal,
  );
  return validateAndFilter(parseModelJson(reranked), survivorNotes, relationTypes);
}

export function relatedNotesTool(context: AgentContext) {
  return defineTool<{ anchorIds: string[]; relationTypes?: RelationType[] }>(
    'find_related_notes',
    'Find existing notes related to one or more anchor notes, with a named and explained ' +
      'relation (synonym, antonym, shared_root, cognate, translation, same_domain, collocation, ' +
      'false_friend). Use when the user asks how a note/word relates to another, or asks for ' +
      'synonyms/antonyms/cognates/etc. Resolve anchorIds first via search_notes or get_notes_by_id. ' +
      'Zero results is a valid, expected outcome — not a failure.',
    {
      type: 'object',
      properties: {
        anchorIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description:
            'Note id(s) to relate. Pass more than one to find notes that bridge all of them, not the union of each.',
        },
        relationTypes: {
          type: 'array',
          items: { type: 'string', enum: RELATION_TYPES },
          description: 'Restrict results to these types, e.g. ["synonym"] when the user names a specific kind.',
        },
      },
      required: ['anchorIds'],
    },
    async ({ anchorIds, relationTypes }, config) => {
      const { matches, filteredOut } = await findRelatedNotes(context, anchorIds, relationTypes, config.signal);
      if (!matches.length) {
        return filteredOut > 0
          ? `No related notes found matching the requested type(s) (${filteredOut} candidate(s) found but excluded by the type filter).`
          : 'No related notes found.';
      }
      return JSON.stringify({ matches, ...(filteredOut > 0 ? { filteredOut } : {}) });
    },
  );
}

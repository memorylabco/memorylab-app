import {
  CONNECTION_RELATIONS,
  connectionSentence,
  stripNoteLinks,
  type ConnectionRelation,
  type ContentDocument,
} from '@memorylab/core';
import { findRelatedNotesIfOn, type ListedConnection } from '@memorylab/storage';

import type { AgentContext } from '../context';
import { ownDocument } from '../context';
import { defineTool } from './define';

type RelatedNoteMatch = { id: string; title: string; relationType?: ConnectionRelation; explanation: string };

type RelateResult = {
  matches: RelatedNoteMatch[];
  /** Count dropped by the relationTypes filter, which tells "filtered to empty" from "found nothing". */
  filteredOut: number;
  /** Why the notes close in meaning are missing, when they are. */
  notice?: string;
};

// The agent preset, which v1 shares, still asks for the word kinds the relate presets found.
const WORD_KINDS: Record<string, ConnectionRelation | null> = {
  synonym: 'sameIdea',
  translation: 'sameIdea',
  antonym: 'contrastsWith',
  shared_root: null,
  cognate: null,
  same_domain: null,
  collocation: null,
  false_friend: null,
};

type RelationType = ConnectionRelation | keyof typeof WORD_KINDS;

const asRelation = (type: RelationType) => (Object.hasOwn(WORD_KINDS, type) ? WORD_KINDS[type] : (type as ConnectionRelation));

const titled = (doc: ContentDocument) => (typeof doc.title === 'string' && doc.title.trim() ? doc.title : 'Untitled note');

const listed = (titles: string[]) =>
  titles.length > 1 ? `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)} together` : titles[0]!;

function explained(anchor: ContentDocument, connection: ListedConnection): RelatedNoteMatch {
  const anchorIsFrom = connection.fromNoteId === anchor.id;
  const [from, to] = anchorIsFrom ? [titled(anchor), connection.title] : [connection.title, titled(anchor)];
  const reason = connection.reason?.trim();
  return {
    id: connection.noteId,
    title: connection.title,
    ...(connection.relation ? { relationType: connection.relation } : {}),
    explanation: `${connectionSentence(from, connection.relation, to)}.${reason ? ` ${reason}` : ''}`,
  };
}

/**
 * Finds the notes related to the anchors: those their applied connections list, each explained by its connection, and
 * then those the content API finds close in meaning to all of them together.
 */
export async function findRelatedNotes(
  context: AgentContext,
  anchorIds: string[],
  relationTypes?: RelationType[],
  signal?: AbortSignal,
): Promise<RelateResult> {
  const none = { matches: [], filteredOut: 0 };
  const userId = context.userId();
  if (!userId) return none;

  const anchors = (await Promise.all(anchorIds.map((id) => ownDocument(context, id, 'note')))).filter(
    (doc): doc is ContentDocument => !!doc,
  );
  if (!anchors.length) return none;

  const seen = new Set<string>();
  const connected: RelatedNoteMatch[] = [];
  for (const anchor of anchors) {
    for (const connection of await context.storage.read('listedConnections', userId, anchor.id)) {
      if (seen.has(connection.id)) continue;
      seen.add(connection.id);
      connected.push(explained(anchor, connection));
    }
  }

  const exclude = [...new Set([...anchors.map((anchor) => anchor.id), ...connected.map((match) => match.id)])];
  let nearest: RelatedNoteMatch[] = [];
  let notice: string | undefined;
  try {
    const found = await findRelatedNotesIfOn(
      context.api,
      {
        title: anchors.map((anchor) => String(anchor.title ?? '')).join('\n'),
        content: anchors.map((anchor) => stripNoteLinks(String(anchor.content ?? ''))).join('\n\n'),
        exclude,
      },
      signal,
    );
    if (found === null) {
      notice = "Finding notes by meaning is off for now, so only the notes' connections were searched.";
    } else {
      const taken = new Set(exclude);
      const close = `Close in meaning to ${listed(anchors.map(titled))}`;
      nearest = (
        await context.storage.read(
          'connectionCandidates',
          userId,
          anchors[0]!.id,
          found.map((note) => note.id),
        )
      )
        .filter((note) => !taken.has(note.id))
        .map((note) => ({ ...note, explanation: `${close}, but no connection between them says how.` }));
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    notice = "Finding notes by meaning failed, so only the notes' connections were searched.";
  }

  const all = [...connected, ...nearest];
  const wanted = new Set(relationTypes?.map(asRelation));
  const matches = relationTypes?.length ? all.filter((match) => match.relationType && wanted.has(match.relationType)) : all;
  return { matches, filteredOut: all.length - matches.length, ...(notice ? { notice } : {}) };
}

export function relatedNotesTool(context: AgentContext) {
  return defineTool<{ anchorIds: string[]; relationTypes?: RelationType[] }>(
    'find_related_notes',
    'Find existing notes related to one or more anchor notes. Each match has an explanation of how it relates: ' +
      "a note the anchor's saved connections list comes with the connection's type (prerequisite, exampleOf, " +
      'partOf, causes, contrastsWith, sameIdea) and its reason; a note close in meaning has no type, and its ' +
      'explanation says only that it is close in meaning. Use when the user asks how a note relates to another, ' +
      'or asks for related notes. Resolve anchorIds first via search_notes or get_notes_by_id. ' +
      'Zero results is a valid, expected outcome — not a failure.',
    {
      type: 'object',
      properties: {
        anchorIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description:
            'Note id(s) to relate. Pass more than one to also learn how they connect to each other, and to find ' +
            'notes close in meaning to all of them together.',
        },
        relationTypes: {
          type: 'array',
          items: { type: 'string', enum: [...CONNECTION_RELATIONS, ...Object.keys(WORD_KINDS)] },
          description:
            'Restrict results to connections of these types when the user names a kind. A synonym or translation ' +
            'is sameIdea and an antonym contrastsWith; no connection has the other word kinds. Leaves out every ' +
            'note close in meaning, which has no type.',
        },
      },
      required: ['anchorIds'],
    },
    async ({ anchorIds, relationTypes }, config) => {
      const { matches, filteredOut, notice } = await findRelatedNotes(context, anchorIds, relationTypes, config.signal);
      if (!matches.length) {
        const found =
          filteredOut > 0
            ? `No related notes found matching the requested type(s) (${filteredOut} candidate(s) found but excluded by the type filter).`
            : 'No related notes found.';
        return notice ? `${found} ${notice}` : found;
      }
      return JSON.stringify({ matches, ...(filteredOut > 0 ? { filteredOut } : {}), ...(notice ? { notice } : {}) });
    },
  );
}

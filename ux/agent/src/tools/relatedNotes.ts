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

type RelatedNoteMatch = {
  id: string;
  title: string;
  /** A saved connection, which may have no type, or the content API's search by meaning. */
  source: 'connection' | 'meaning';
  relationType?: ConnectionRelation;
  explanation: string;
};

type RelateResult = {
  matches: RelatedNoteMatch[];
  /** Count dropped by the relationTypes filter, which tells "filtered to empty" from "found nothing". */
  filteredOut: number;
  /** Why the notes close in meaning are missing, and how a word kind asked for was matched. */
  notice?: string;
};

// The agent preset, which v1 shares, still asks for the word kinds the relate presets found.
const WORD_KINDS = new Map<string, ConnectionRelation | null>([
  ['synonym', 'sameIdea'],
  ['translation', 'sameIdea'],
  ['antonym', 'contrastsWith'],
  ['shared_root', null],
  ['cognate', null],
  ['same_domain', null],
  ['collocation', null],
  ['false_friend', null],
]);

const asRelation = (type: string) => (WORD_KINDS.has(type) ? (WORD_KINDS.get(type) ?? null) : (type as ConnectionRelation));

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
    source: 'connection',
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
  relationTypes?: string[],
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
  const notices: string[] = [];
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
      notices.push("Finding notes by meaning is off for now, so only the notes' connections were searched.");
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
        .map((note) => ({ ...note, source: 'meaning' as const, explanation: `${close}, but no connection between them says how.` }));
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    notices.push("Finding notes by meaning failed, so only the notes' connections were searched.");
  }

  const all = [...connected, ...nearest];
  const wanted = new Set(relationTypes?.map(asRelation));
  const matches = relationTypes?.length ? all.filter((match) => match.relationType && wanted.has(match.relationType)) : all;
  const broadened = (relationTypes ?? []).flatMap((type) => {
    const relation = WORD_KINDS.get(type);
    return relation ? [`${type} was matched as ${relation}`] : [];
  });
  if (broadened.length && matches.length) {
    notices.push(
      `${broadened.join(' and ')}, a broader type: report how each note connects as its explanation says, ` +
        'not that it is the word relation asked for.',
    );
  }
  const notice = notices.join(' ');
  return { matches, filteredOut: all.length - matches.length, ...(notice ? { notice } : {}) };
}

export function relatedNotesTool(context: AgentContext) {
  return defineTool<{ anchorIds: string[]; relationTypes?: string[] }>(
    'find_related_notes',
    'Find existing notes related to one or more anchor notes. Each match has a source and an explanation of how ' +
      'it relates. Source "connection" is a link the user has saved: its explanation says how the notes connect, ' +
      'with its type (prerequisite, exampleOf, partOf, causes, contrastsWith, sameIdea) and reason where it has ' +
      'them; a link with neither says only that the notes are connected. Source "meaning" is a note close in ' +
      'meaning with no saved link, so nothing says how it relates. Use when the user asks how a note relates to ' +
      'another, or asks for related notes. Resolve anchorIds first via search_notes or get_notes_by_id. ' +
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
          items: { type: 'string', enum: [...CONNECTION_RELATIONS, ...WORD_KINDS.keys()] },
          description:
            'Restrict results to connections of these types when the user names a kind. A synonym or translation ' +
            'matches sameIdea and an antonym contrastsWith, which are broader: a match is a candidate, not evidence ' +
            'of the word relation. No connection has the other word kinds. Leaves out every link without a type ' +
            'and every note close in meaning.',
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

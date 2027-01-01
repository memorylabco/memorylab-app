import { fold, NOTE_LINK, type ContentDocument } from '@memorylab/core';

import type { AgentContext } from '../context';
import { ownDocument } from '../context';

// What a change does to a note, worked out here for both the review the user reads and the tool that makes it.

export type TagChange = { addTags?: string[]; removeTags?: string[] };

export type NoteChange = TagChange & { title?: string; content?: string; isArchived?: boolean };

export const tagsOf = (note: ContentDocument): string[] => note.tags ?? [];

export const titleOf = (doc: ContentDocument) => String(doc.title ?? '');

/** The tags the change adds that the note doesn't have, and those it removes that the note has. */
export function tagsChanged(note: ContentDocument, { addTags = [], removeTags = [] }: TagChange) {
  const current = tagsOf(note);
  return {
    added: [...new Set(addTags)].filter((tag) => !current.includes(tag) && !removeTags.includes(tag)),
    removed: [...new Set(removeTags)].filter((tag) => current.includes(tag)),
  };
}

/** The fields the change gives the note that differ from what it has. */
export function fieldsChanged(note: ContentDocument, change: NoteChange): Record<string, unknown> {
  const { added, removed } = tagsChanged(note, change);
  return {
    ...(change.title !== undefined && change.title !== note.title ? { title: change.title } : {}),
    ...(change.content !== undefined && change.content !== note.content ? { content: change.content } : {}),
    ...(added.length || removed.length ? { tags: [...tagsOf(note).filter((tag) => !removed.includes(tag)), ...added] } : {}),
    ...(change.isArchived !== undefined && change.isArchived !== (note.isArchived === true) ? { isArchived: change.isArchived } : {}),
  };
}

// A link to a note, or to a title no note has yet.
const LINK = new RegExp(`${NOTE_LINK.source}|\\[\\[([^[\\]|]+)\\]\\]`, 'g');

/**
 * The text with each link to a note that isn't the user's made a link to no note, as the review shows it, and the
 * titles of its links to no note. Links already in `before` stay as they are.
 */
export async function linksChecked(context: AgentContext, content: string, before = ''): Promise<{ content: string; toNoNote: string[] }> {
  const kept = new Set(before.match(LINK) ?? []);
  const missing = new Map<string, string>();
  const toNoNote: string[] = [];
  for (const [link, id, text, unwritten] of content.matchAll(LINK)) {
    if (kept.has(link) || missing.has(link)) continue;
    if (id !== undefined && (await ownDocument(context, id, 'note'))) continue;
    const title = (text ?? unwritten)!;
    missing.set(link, `[[${title}]]`);
    toNoNote.push(title);
  }
  return { content: content.replace(LINK, (link) => missing.get(link) ?? link), toNoNote: [...new Set(toNoNote)] };
}

/** The title of the deck, or undefined when there is no such deck. */
export async function deckTitled(context: AgentContext, id: unknown): Promise<string | undefined> {
  if (typeof id !== 'string' || !id) return undefined;
  const deck = await ownDocument(context, id, 'deck');
  return deck && titleOf(deck);
}

const nameOf = (title: string) => fold(title.trim());

/** Whether one name holds the other, as "bio" or "my biology deck" does for "Biology". */
const sameName = (a: string, b: string) => nameOf(a).includes(nameOf(b)) || nameOf(b).includes(nameOf(a));

/** What is wrong with archiving or deleting the note when the model named it `title`, or undefined. */
export function wrongNote(note: ContentDocument, title: string | undefined): string | undefined {
  if (!title?.trim() || !titleOf(note).trim() || sameName(titleOf(note), title)) return undefined;
  return `That id is the note "${titleOf(note)}", not "${title}". To take part of a note's text out, call update_note with replace. To archive or delete the whole note, pass its own title.`;
}

/** The user's deck of this very name, archived or not. */
async function deckNamed({ storage, userId }: AgentContext, title: string): Promise<ContentDocument | undefined> {
  const user = userId() ?? '';
  const decks = [...(await storage.read('decks', user)), ...(await storage.read('archivedDecks', user))];
  return decks.find((deck) => nameOf(titleOf(deck)) === nameOf(title));
}

const notMadeYet = (title: string) => `The deck "${title}" is one of this turn's own changes, and has no id until the user approves it. Wait for its id.`;

/** Why a deck by this name can't be made, or undefined. */
export async function deckTaken(context: AgentContext, title: string): Promise<string | undefined> {
  const same = await deckNamed(context, title);
  if (!same) return undefined;
  if (same.proposed) return notMadeYet(titleOf(same));
  return `The user already has the deck "${titleOf(same)}" (id="${same.id}"). Use it, unless they asked for a second deck with that name.`;
}

/** What is wrong with putting a note in the deck `deckId` when the user named `deckTitle`, or undefined. */
export async function wrongDeck(context: AgentContext, deckId: string | null, deckTitle: string | null | undefined): Promise<string | undefined> {
  if (!deckTitle?.trim()) return undefined;
  const missing = 'If get_decks lists no deck by that name, ask_user which deck to use, or whether to create it.';
  if (deckId === null) return `The user named the deck "${deckTitle}", but deckId is null, which puts the note in no deck. Pass its id from get_decks. ${missing}`;
  const deck = await deckTitled(context, deckId);
  if (deck === undefined || nameOf(deck) === nameOf(deckTitle)) return undefined;
  const exact = await deckNamed(context, deckTitle);
  if (exact?.proposed) return notMadeYet(titleOf(exact));
  if (exact) return `deckId is the deck "${deck}", but the user has the deck "${titleOf(exact)}" (id="${exact.id}"), as they named it. Pass that id.`;
  if (sameName(deck, deckTitle)) return undefined;
  return `deckId is the deck "${deck}", but the user named "${deckTitle}". If they mean "${deck}", pass that as deckTitle. ${missing}`;
}

/** The note's deck as the model is told it, so that it never says the note is in a deck it isn't in. */
export const deckForModel = (title: string | undefined) => title ?? 'None: the note is in no deck.';

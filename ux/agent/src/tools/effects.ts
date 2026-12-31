import { fold, type ContentDocument } from '@memorylab/core';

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

const LINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;

/**
 * The text with each link to a note that isn't the user's made a link to no note, as the review shows it, and the
 * titles of its links to no note. Links already in `before` stay as they are.
 */
export async function linksChecked(context: AgentContext, content: string, before = ''): Promise<{ content: string; toNoNote: string[] }> {
  const kept = new Set(before.match(LINK) ?? []);
  const missing = new Map<string, string>();
  const toNoNote: string[] = [];
  for (const [link, target, text] of content.matchAll(LINK)) {
    if (kept.has(link) || missing.has(link)) continue;
    if (text !== undefined && (await ownDocument(context, target!, 'note'))) continue;
    missing.set(link, `[[${text ?? target}]]`);
    toNoNote.push(text ?? target!);
  }
  return { content: content.replace(LINK, (link) => missing.get(link) ?? link), toNoNote: [...new Set(toNoNote)] };
}

/** Text to add to a note, after the words `after` or at its end. */
export type Addition = { text: string; after?: string };

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
const BLOCK = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>|\||```|\$\$)/;

/** What goes between two texts so that the second doesn't run into a list, heading or other block, or the other way. */
function between(before: string, after: string): string {
  if (!before.trim() || /\s$/.test(before) || /^\s/.test(after)) return '';
  const above = before.slice(before.lastIndexOf('\n') + 1);
  if (LIST_ITEM.test(above) && LIST_ITEM.test(after)) return '\n';
  return BLOCK.test(above) || BLOCK.test(after) ? '\n\n' : ' ';
}

/** Where the addition goes in the note's text, or what is wrong with the words it names. */
function placeOf(content: string, { after }: Addition): number | string {
  if (!after?.trim()) return content.trimEnd().length;
  const first = content.indexOf(after);
  if (first === -1) return "The words in after are not in the note as you wrote them. Copy them from get_notes_by_id, or leave after out to add at the end.";
  if (content.includes(after, first + 1)) return 'The words in after are in the note more than once. Give more of the words before the place.';
  return first + after.length;
}

export function additionRefused(content: string, addition: Addition): string | undefined {
  const place = placeOf(content, addition);
  return typeof place === 'string' ? place : undefined;
}

/** The note's text with the addition, and nothing else changed. */
export function withAdded(content: string, addition: Addition): string {
  const place = placeOf(content, addition);
  if (typeof place === 'string') throw new Error(place);
  const [above, below] = [content.slice(0, place), content.slice(place)];
  const start = `${above}${between(above, addition.text)}${addition.text}`;
  const rest = below.replace(/^ +/, '');
  // A block in the middle of a paragraph ends the line it is on.
  if (rest && !rest.startsWith('\n') && between(addition.text, rest) === '\n\n') return `${start}\n\n${rest}`;
  return `${start}${below && between(start, below)}${below}`;
}

/** The new text an update_note call gives a note, whole or by adding to it, or undefined if it gives none. */
export const newContent = (note: ContentDocument | undefined, { content, add }: { content?: string; add?: Addition }) =>
  add ? withAdded(String(note?.content ?? ''), add) : content;

/** The title of the deck, or undefined when there is no such deck. */
export async function deckTitled(context: AgentContext, id: unknown): Promise<string | undefined> {
  if (typeof id !== 'string' || !id) return undefined;
  const deck = await ownDocument(context, id, 'deck');
  return deck && titleOf(deck);
}

const nameOf = (title: string) => fold(title.trim());

/** Whether one name holds the other, as "bio" or "my biology deck" does for "Biology". */
const sameName = (a: string, b: string) => nameOf(a).includes(nameOf(b)) || nameOf(b).includes(nameOf(a));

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

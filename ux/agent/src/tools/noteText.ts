import { NOTE_LINK, type ContentDocument } from '@memorylab/core';

import { losesText, wordEdits, wordsIn, wordsMissing } from '../textEdits';

// What an update_note call makes of a note's text. The model names only the words it changes, so that it can change a
// note longer than it can write out, and can't leave out or alter the rest.

/** Text to add to a note, and where: at its start or end, or beside words it has. */
export type Addition = { text: string; where: 'start' | 'end' | 'before' | 'after'; words?: string };

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
const ROW = /^\s*\|/;
const BLOCK = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>|\||```|\$\$)/;

/** What goes between two texts so that the second doesn't run into a list, heading or other block, or the other way. */
function between(before: string, after: string): string {
  if (!before.trim() || /\s$/.test(before) || /^[\s,.;:!?)]/.test(after)) return '';
  const above = before.slice(before.lastIndexOf('\n') + 1);
  if ((LIST_ITEM.test(above) && LIST_ITEM.test(after)) || (ROW.test(above) && ROW.test(after))) return '\n';
  return BLOCK.test(above) || BLOCK.test(after) ? '\n\n' : ' ';
}

function placeOf(content: string, { where, words }: Addition): number {
  if ((where === 'start' || where === 'end') && words?.trim()) {
    throw new Error(`where is "${where}", which is the ${where} of the whole note, but you gave words too. Set where to "after" or "before" to put the text beside them, or leave words out.`);
  }
  if (where === 'start') return 0;
  if (where === 'end') return content.trimEnd().length;
  if (!words?.trim()) throw new Error(`Give words to say which words the text goes ${where}, or set where to "end".`);
  const places = placesOf(content, words);
  if (places.length === 0) throw new Error(`The note has no "${words}" to put the text ${where}. Copy the words exactly from the note, which get_notes_by_id gives whole.`);
  if (places.length > 1) throw new Error(`"${words}" is in the note more than once. Give more of the words around the place.`);
  const place = where === 'before' ? places[0]! : places[0]! + words.length;
  if (joins(content[place - 1], content[place])) throw new Error(`"${words}" is only part of a word there. Give whole words.`);
  return place;
}

// The line under a table's heading.
const RULE = /^[\s|:-]*-[\s|:-]*$/;

/** Whether the text is rows of a table without its heading, which alone make no table. */
const isLooseRow = (text: string) => {
  const lines = text.trim().split('\n');
  return lines.every((line) => ROW.test(line)) && !lines.some((line) => RULE.test(line));
};

/** Whether a row put after this text would be one of a table's, under its heading. */
function inTable(above: string): boolean {
  const lines = above.replace(/\n$/, '').split('\n');
  const rows = lines.slice(lines.findLastIndex((line) => !ROW.test(line)) + 1);
  return rows.some((line) => RULE.test(line));
}

/** The note's text with the addition, and nothing else changed. */
function withAdded(content: string, addition: Addition, gap = between): string {
  const place = placeOf(content, addition);
  const [above, below] = [content.slice(0, place), content.slice(place)];
  if (isLooseRow(addition.text) && !inTable(above)) {
    throw new Error('This is a row of a table, and the place you gave is not in one. Set where to "after", and words to the last row of the table.');
  }
  const start = `${above}${gap(above, addition.text)}${addition.text}`;
  const rest = below.replace(/^ +/, '');
  // A block in the middle of a paragraph ends the line it is on.
  if (rest && !rest.startsWith('\n') && gap(addition.text, rest) === '\n\n') return `${start}\n\n${rest}`;
  return `${start}${below && gap(start, below)}${below}`;
}

/** Words to take out of a note, and what goes in their place, which is nothing when they are deleted. */
export type Replacement = { old: string; new: string; all?: boolean };

const WORD = /[\p{L}\p{N}]/u;
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const joins = (a: string | undefined, b: string | undefined) => !!a && !!b && WORD.test(a) && WORD.test(b) && !UNSPACED.test(a) && !UNSPACED.test(b);

const WEB_LINK_END = /\]\(([^)\s]+)[^)]*\)/g;

/** The parts of links the user doesn't see: their marks, and the note or web address each goes to. */
const hiddenIn = (content: string) => [
  ...[...content.matchAll(NOTE_LINK)].map(({ 0: link, 1: id, 2: title, index }) => ({
    start: index,
    end: index + link.length - title!.length - ']]'.length,
    address: index + 2,
    addressEnd: index + 2 + id!.length,
  })),
  ...[...content.matchAll(WEB_LINK_END)].map(({ 0: end, 1: url, index }) => ({
    start: index,
    end: index + end.length,
    address: index + 2,
    addressEnd: index + 2 + url!.length,
  })),
];

/** Where the words are in the text the user sees: as whole words, or failing that, within others. */
function placesOf(content: string, words: string): number[] {
  const hidden = hiddenIn(content);
  // Words that hold all of an address are meant to change it. Any less would break the link.
  const cutsOne = (from: number, to: number) =>
    hidden.some(({ start, end, address, addressEnd }) => from < end && to > start && !(from <= address && to >= addressEnd));
  const places: number[] = [];
  for (let at = content.indexOf(words); at !== -1; at = content.indexOf(words, at + words.length)) {
    if (!cutsOne(at, at + words.length)) places.push(at);
  }
  const whole = places.filter((at) => !joins(content[at - 1], words[0]) && !joins(words.at(-1), content[at + words.length]));
  return whole.length > 0 ? whole : places;
}

const BARE_LINE = /^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)?\s*$/;

/** The texts either side of deleted words, joined with no gap, empty line or empty list item where they were. */
function closed(before: string, after: string): string {
  const line = before.lastIndexOf('\n') + 1;
  const end = after.indexOf('\n');
  if (BARE_LINE.test(before.slice(line)) && !(end === -1 ? after : after.slice(0, end)).trim()) {
    const above = before.slice(0, line);
    const below = end === -1 ? '' : after.slice(end + 1);
    if (!below.trim()) return above.trimEnd() + below;
    return /(?:^|\n)[ \t]*\n$/.test(above) || above === '' ? above + below.replace(/^(?:[ \t]*\n)+/, '') : above + below;
  }
  const rest = before === '' || /\s$/.test(before) ? after.replace(/^[ \t]+/, '') : after;
  const stop = /^[ \t]*[.!?]+/.exec(rest)?.[0];
  // All of a sentence went but its full stop, which would be left on its own.
  if (stop && /(?:^|[.!?\n])[ \t]*$/.test(before)) return closed(before, rest.slice(stop.length));
  if (stop) return before.replace(/[ \t,;:]+$/, '') + rest.trimStart();
  if (/^[ \t]*[,;:]/.test(rest)) return before.replace(/[ \t]*[,;:]?[ \t]*$/, '') + rest.trimStart();
  return (/^(?:\)|\s*\n|\s*$)/.test(rest) ? before.replace(/[ \t]+$/, '') : before) + rest;
}

function withReplaced(content: string, { old: given, new: next, all }: Replacement): string {
  if (!given.trim()) throw new Error('old is empty. Give the words to take out, or use add to put text in without taking any out.');
  if (given === next) throw new Error(`old and new are the same: "${given}".`);
  // The space around deleted words is closed up the same way whether or not the model gave it.
  const old = next === '' && given.trim() ? given.trim() : given;
  const places = placesOf(content, old);
  if (places.length === 0) throw new Error(`The note has no "${old}". Copy the words exactly from the note, which get_notes_by_id gives whole.`);
  if (places.length > 1 && !all) {
    throw new Error(`"${old}" is in the note ${places.length} times. Give more of the words around the one to change, or set all to true to change every one.`);
  }
  return places.reverse().reduce((text, at) => {
    const [before, after] = [text.slice(0, at), text.slice(at + old.length)];
    return next === '' ? closed(before, after) : `${before}${next}${after}`;
  }, content);
}

// A sentence, or a line of a list or table.
const pieces = (text: string) =>
  text
    .split(/\n|(?<=[.!?])\s+/)
    .map((piece) => piece.trim())
    .filter((piece) => wordsIn(piece) > (LIST_ITEM.test(piece) || ROW.test(piece) ? 0 : 1));

/** Something the text has more often after a change that put it in, though it had it before. */
function doubled(before: string, after: string, putIn: string[]): string | undefined {
  const [had, has] = [pieces(before), pieces(after)];
  const times = (list: string[], piece: string) => list.filter((other) => other === piece).length;
  return putIn.flatMap(pieces).find((piece) => times(had, piece) > 0 && times(has, piece) > times(had, piece));
}

/** Whether the words are all of a paragraph. */
const isParagraph = (content: string, words: string) => `\n\n${content.trim()}\n\n`.includes(`\n\n${words.trim()}\n\n`);
const apart = (above: string, below: string) => (!above.trim() || /\n\n$/.test(above) || /^\n\n/.test(below) ? '' : '\n\n');

export type NewText = { content?: string; replace?: Replacement[]; add?: Addition };

/** The words an update_note call puts in a note's text, or undefined when it gives the whole text. */
export const wordsPutIn = ({ replace, add }: NewText): string | undefined =>
  replace || add ? [...(replace ?? []).map((each) => each.new), add?.text ?? ''].filter((words) => words.trim()).join('\n') : undefined;

/** The new text an update_note call gives a note, or undefined if it gives none. It throws why, if it can't. */
export function newContent(note: ContentDocument | undefined, { content, replace, add }: NewText): string | undefined {
  if (!replace && !add) return content;
  if (content !== undefined) throw new Error("Give content or replace and add, not both: content already has the note's whole new text.");
  const before = String(note?.content ?? '');
  const replaced = (replace ?? []).reduce(withReplaced, before);
  const movesParagraph = add && replace?.some(({ old, new: next }) => next === '' && old.trim() === add.text.trim() && isParagraph(before, old));
  const after = add ? withAdded(replaced, movesParagraph ? { ...add, text: add.text.trim() } : add, movesParagraph ? apart : between) : replaced;
  if (losesText(replaced, after)) throw new Error('The text to add would change words the note has. Put it somewhere else.');
  const twice = doubled(before, after, [...(replace ?? []).map(({ new: next }) => next), ...(add ? [add.text] : [])]);
  if (twice) {
    throw new Error(`The note already has "${twice}", and this would put it in again. To move it, take it out with replace too. If the user wants it twice, use content.`);
  }
  return after;
}

const LISTED = 10;

/** What a change took out of a note's text and put in, for the model to tell the user no more than that. */
export function textChanged(before: string, after: string) {
  if (before === after) return {};
  const nothing = 'Nothing: every word the note had is still in it.';
  const edits = wordEdits(before, after);
  if (!edits) {
    return { takenOut: losesText(before, after) ? `${wordsMissing(before, after)} words` : nothing, putIn: `${wordsMissing(after, before)} words` };
  }
  const of = (kind: 'removed' | 'added') => {
    const words = edits.flatMap((edit) => (edit.kind === kind && edit.text.trim() ? [edit.text.trim()] : []));
    return words.length > LISTED ? [...words.slice(0, LISTED), `and ${words.length - LISTED} more`] : words;
  };
  const [takenOut, putIn] = [of('removed'), of('added')];
  return { takenOut: takenOut.length ? takenOut : nothing, putIn: putIn.length ? putIn : 'Nothing' };
}

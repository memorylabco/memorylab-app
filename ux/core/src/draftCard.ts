import type { Card, CardKind } from './draftedCard';
import { clozeAnswers } from './cloze';
import { formulasForNote } from './formulas';
import { stripNoteLinks } from './noteLinks';
import type { NoteText } from './noteWords';

/** A request to the content API as the signed-in user, by its path after `/api`. */
type Send<Signal> = (
  path: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: Signal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const text = (value: unknown) => (typeof value === 'string' ? formulasForNote(value) : '');

/** The one card an AI reply holds, as a note stores it, if it can be asked. */
export function cardInReply(reply: { flashcard?: any; cloze?: any } | null): Card | null {
  const { flashcard, cloze } = reply ?? {};
  const [front, back] = [text(flashcard?.front), text(flashcard?.back)];
  if (front.trim() && back.trim()) return { flashcard: { front, back, hint: text(flashcard.hint) } };
  const blanked = text(cloze?.text);
  return clozeAnswers(blanked).some(Boolean) ? { cloze: { title: text(cloze.title), text: blanked } } : null;
}

/**
 * Asks the content API to draft one card for a note: of the kind it picks, which can be none, or of the kind given. It
 * throws when the draft fails, as one of a picked kind does on an API that doesn't know `pick`.
 */
export async function draftCard<Signal>(
  send: Send<Signal>,
  { noteId, title, content }: NoteText & { noteId: string },
  kind: CardKind | 'pick',
  signal?: Signal,
): Promise<Card | null> {
  const response = await send('/ai/completion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preset: 'capture-suggest',
      capture: { kind, noteId, title, content: stripNoteLinks(content), decks: [], tags: [] },
    }),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new Error(`capture-suggest failed with ${response.status}`);
  const { text: reply } = (await response.json()) as { text?: unknown };
  return cardInReply(JSON.parse(typeof reply === 'string' ? reply : 'null'));
}

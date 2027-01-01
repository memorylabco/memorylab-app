import { clozeAnswers, stripNoteLinks } from '@memorylab/core';

import type { AgentContext } from '../context';
import type { DraftedNote } from '../types';
import { boolean, defineTool, idOrNull, string, stringOrNull, strings } from './define';
import { deckForModel, deckTitled } from './effects';

type DraftArgs = {
  title: string;
  content: string;
  subject: string;
  deckId: string | null;
  deckSubject: string | null;
  deckFits: boolean;
  tags?: string[];
  flashcard?: { front: string; back: string; hint?: string };
  cloze?: { text: string };
  replaces?: string;
};

/** The note a draft_note call drafted, as its answer tells the model, or undefined for any other answer. */
export function draftedNote(answer: string): DraftedNote | undefined {
  try {
    const { deck: _deck, tagsLeftOut: _tags, ...draft } = JSON.parse(answer) as DraftedNote & Record<string, unknown>;
    return typeof draft.id === 'string' && typeof draft.title === 'string' ? (draft as DraftedNote) : undefined;
  } catch {
    return undefined;
  }
}

/** Drafts a note, which saves nothing. `drafted` says whether an id is a draft of the thread's, which a call can replace. */
export function draftNote(context: AgentContext, drafted: (id: string) => boolean) {
  return defineTool<DraftArgs>(
    'draft_note',
    'Draft a note, with a flashcard or a cloze, for the user to save, edit or remove. Saves nothing. ' +
      "Returns the draft, with its id and the deck and tags it has, which may not be those asked for. Pass replaces with an earlier draft's id to change that draft.",
    {
      type: 'object',
      properties: {
        title: string('The word, term or idea to learn'),
        content: string('A short markdown explanation that stands on its own'),
        // Given only the deck to choose, the model takes the nearest there is, so it says what both are about and then judges.
        subject: string('What the note is about, as narrowly as a course would name it: "English vocabulary", "physics" or "European history", never "Science" or "Humanities"'),
        deckId: idOrNull('Id of the deck nearest that subject, from get_decks, or null when none is near or there are none'),
        deckSubject: stringOrNull('What the deck deckId names is about, going by its title alone, or null for no deck'),
        deckFits: boolean(
          'Whether the note is about what that deck is about, so that someone studying only that would want it. ' +
            'false for a deck that is only in the same topic or the nearest there is. true when the user named the deck',
        ),
        tags: strings('Tags from get_tags'),
        flashcard: {
          type: 'object',
          properties: { front: string('The question or cue'), back: string('The answer'), hint: string('A clue, or ""') },
          required: ['front', 'back'],
          additionalProperties: false,
        },
        cloze: {
          type: 'object',
          properties: { text: string('The key fact, with each blank in {{ }}') },
          required: ['text'],
          additionalProperties: false,
        },
        replaces: string("Id of the earlier draft this one changes"),
      },
      required: ['title', 'content', 'subject', 'deckId', 'deckSubject', 'deckFits'],
    },
    async ({ title, content, deckId, deckFits, tags = [], flashcard, cloze, replaces }) => {
      if (!flashcard === !cloze) throw new Error('Give the draft a flashcard or a cloze, and not both.');
      if (cloze && clozeAnswers(cloze.text).length === 0) throw new Error("Put each of the cloze's blanks in {{ }}.");
      const userId = context.userId() ?? '';
      const deck = deckFits ? await deckTitled(context, deckId) : undefined;
      const own = new Set((await context.storage.read('allNotes', userId)).flatMap((doc) => (doc.tags ?? []) as string[]));
      const draft: DraftedNote = {
        id: crypto.randomUUID(),
        ...(replaces !== undefined && drafted(replaces) ? { replaces } : {}),
        title,
        // It is given no note's id, so it can link to none.
        content: stripNoteLinks(content),
        deckId: deck === undefined ? null : deckId,
        tags: [...new Set(tags)].filter((tag) => own.has(tag)),
        ...(flashcard ? { flashcard: { front: flashcard.front, back: flashcard.back, hint: flashcard.hint ?? '' } } : { cloze: { text: cloze!.text } }),
      };
      const tagsLeftOut = [...new Set(tags)].filter((tag) => !own.has(tag));
      return JSON.stringify({ ...draft, deck: deckForModel(deck), ...(tagsLeftOut.length ? { tagsLeftOut } : {}) });
    },
  );
}

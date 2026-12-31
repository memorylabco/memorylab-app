import { clozeAnswers, stripNoteLinks } from '@memorylab/core';

import type { AgentContext } from '../context';
import type { DraftedNote } from '../types';
import { defineTool, idOrNull, string, strings } from './define';
import { deckForModel, deckTitled } from './effects';

type DraftArgs = {
  title: string;
  content: string;
  deckId: string | null;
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
        deckId: idOrNull('Id of the deck to file the note in, from get_decks, or null for no deck'),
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
      required: ['title', 'content', 'deckId'],
    },
    async ({ title, content, deckId, tags = [], flashcard, cloze, replaces }) => {
      if (!flashcard === !cloze) throw new Error('Give the draft a flashcard or a cloze, and not both.');
      if (cloze && clozeAnswers(cloze.text).length === 0) throw new Error("Put each of the cloze's blanks in {{ }}.");
      const userId = context.userId() ?? '';
      const deck = await deckTitled(context, deckId);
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

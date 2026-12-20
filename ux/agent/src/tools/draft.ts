import type { AgentContext } from '../context';
import { ownDocument } from '../context';
import type { DraftedNote } from '../types';
import { defineTool, string, strings } from './define';

type DraftArgs = {
  title: string;
  content: string;
  deckId?: string;
  tags?: string[];
  flashcard?: { front: string; back: string; hint?: string };
  cloze?: { text: string };
  replaces?: string;
};

/** The note a draft_note call drafted, as its answer tells the model, or undefined for any other answer. */
export function draftedNote(answer: string): DraftedNote | undefined {
  try {
    const draft = JSON.parse(answer) as DraftedNote | null;
    return typeof draft?.id === 'string' && typeof draft.title === 'string' ? draft : undefined;
  } catch {
    return undefined;
  }
}

/** Drafts a note, which saves nothing. `drafted` says whether an id is a draft of the thread's, which a call can replace. */
export function draftNote(context: AgentContext, drafted: (id: string) => boolean) {
  return defineTool<DraftArgs>(
    'draft_note',
    'Draft a note, with a flashcard or a cloze, for the user to save, edit or remove. Saves nothing. ' +
      "Returns the draft, with its id. Pass replaces with an earlier draft's id to change that draft.",
    {
      type: 'object',
      properties: {
        title: string('The word, term or idea to learn'),
        content: string('A short markdown explanation that stands on its own'),
        deckId: string('Id of the deck to file the note under, from get_decks'),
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
      required: ['title', 'content'],
    },
    async ({ title, content, deckId, tags = [], flashcard, cloze, replaces }) => {
      if (!flashcard === !cloze) throw new Error('Give the draft a flashcard or a cloze, and not both.');
      if (cloze && !/\{\{[^}]+\}\}/.test(cloze.text)) throw new Error("Put each of the cloze's blanks in {{ }}.");
      const userId = context.userId() ?? '';
      const deck = deckId !== undefined && (await ownDocument(context, deckId, 'deck')) ? deckId : null;
      const own = new Set((await context.storage.read('allNotes', userId)).flatMap((doc) => (doc.tags ?? []) as string[]));
      const draft: DraftedNote = {
        id: crypto.randomUUID(),
        ...(replaces !== undefined && drafted(replaces) ? { replaces } : {}),
        title,
        content,
        deckId: deck,
        tags: [...new Set(tags)].filter((tag) => own.has(tag)),
        ...(flashcard ? { flashcard: { front: flashcard.front, back: flashcard.back, hint: flashcard.hint ?? '' } } : { cloze: { text: cloze!.text } }),
      };
      return JSON.stringify(draft);
    },
  );
}

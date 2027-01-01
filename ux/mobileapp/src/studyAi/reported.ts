import type { Message, OperationPlan } from '@memorylab/agent';
import { answerText } from '@memorylab/agent/answerText';
import { changeLines, changeText } from '@memorylab/agent/changeLines';
import { changeParts, wordsShown, type ChangePart } from '@memorylab/agent/changeParts';
import { stripNoteLinks } from '@memorylab/core';

type Answer = Extract<Message, { role: 'assistant' }>;

const joined = (parts: string[], by: string) => parts.filter((part) => part.trim() !== '').join(by);

/** An answer's words as it was given, with the notes it drafted. */
export function reportedAnswer({ content, drafts = [] }: Answer) {
  const drafted = drafts.flatMap(({ title, content, flashcard, cloze }) => [
    `**${title}**`,
    content,
    ...(flashcard ? [flashcard.front, flashcard.back, flashcard.hint] : [cloze.text]),
  ]);
  return joined([answerText(content), ...drafted], '\n\n');
}

/** What Study AI wrote in part of a change, with only the words beside it of a text it changes, and no text it takes out. */
function written(part: ChangePart): string {
  if (part.kind === 'text') return part.old ? '' : stripNoteLinks(part.markdown);
  if (part.kind === 'notes' || !part.edits.some(({ kind }) => kind === 'added')) return '';
  const shown = wordsShown(part.edits, false).filter(({ kind }) => kind !== 'removed');
  return stripNoteLinks(shown.map(({ text }) => text).join(''));
}

/** The changes of one turn in words, as Study AI proposed them. */
export function reportedChanges(plans: OperationPlan[]) {
  const changes = plans.flatMap(({ actions }) =>
    actions.map((action) => {
      const detail = action.payload?.list ? undefined : changeLines[action.type]?.(action).detail;
      return joined([changeText(action), detail ?? '', ...changeParts(action).map(written)], '\n');
    }),
  );
  return joined(changes, '\n\n');
}

/** What the person last said before a place in the history, with the question when it replied to one. */
export function messageBefore(history: Message[], at: number): string | undefined {
  for (const message of history.slice(0, at).reverse()) {
    if (message.role === 'user') return message.content;
    if (message.role === 'clarification-result') return `${message.question} ${message.answer}`;
  }
  return undefined;
}

import type { Message, OperationAction, OperationPlan } from '@memorylab/agent';
import { answerText } from '@memorylab/agent/answerText';
import { changeLines, changeText } from '@memorylab/agent/changeLines';
import { changeParts } from '@memorylab/agent/changeParts';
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

/** What Study AI wrote of a change's text, without the words that were the note's already. */
function written(action: OperationAction): string[] {
  if (action.wrote !== undefined) return [stripNoteLinks(action.wrote)];
  return changeParts(action).map((part) => {
    if (part.kind === 'notes') return '';
    if (part.kind === 'text') return part.old ? '' : stripNoteLinks(part.markdown);
    const added = part.edits.filter(({ kind }) => kind === 'added');
    return stripNoteLinks(added.map(({ text }) => text.trim()).join(' … '));
  });
}

/** The changes of one turn in words, as Study AI proposed them. */
export function reportedChanges(plans: OperationPlan[]) {
  const changes = plans.flatMap(({ actions }) =>
    actions.map((action) => {
      const detail = action.payload?.list ? undefined : changeLines[action.type]?.(action).detail;
      return joined([changeText(action), detail ?? '', ...written(action)], '\n');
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

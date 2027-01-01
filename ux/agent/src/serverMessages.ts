import { AIMessage, HumanMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';

import type { AiMessage } from './ai';
import { lengthWarning } from './answerLimit';
import { recordText } from './quizRecord';
import type { QuizRecord } from './quizRecord';
import type { DraftMark, MessageAttachment, SavedAs } from './types';

type QuizResult = { question: string; correctAnswer: string; userAnswer: string; index: number; total: number };

const sameAnswer = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function fromHuman(message: HumanMessage): AiMessage[] {
  const kwargs = message.additional_kwargs ?? {};
  if (kwargs.quizRecord) return [{ role: 'user', content: recordText(kwargs.quizRecord as QuizRecord) }];
  const quiz = kwargs.quizResult as QuizResult | undefined;
  if (quiz) {
    const verdict = sameAnswer(quiz.userAnswer, quiz.correctAnswer) ? 'correct' : 'incorrect';
    return [
      { role: 'user', content: `[Quiz Q${quiz.index + 1}/${quiz.total}: "${quiz.question}" → "${quiz.userAnswer}" (${verdict})]` },
    ];
  }
  const mark = kwargs.draftMark as ({ draftId: string; title: string; savedAs?: SavedAs } & DraftMark) | undefined;
  if (mark) {
    const { savedAs } = mark;
    const where = savedAs ? ` "${savedAs.title}" ${savedAs.deck === null ? 'in no deck' : `in the deck "${savedAs.deck}"`}` : '';
    const did =
      mark.status === 'saved'
        ? `saved it as the note${where}. That note's id is "${mark.noteId}", not the draft's`
        : { removed: 'removed it', drafted: 'undid saving or removing it' }[mark.status];
    return [{ role: 'user', content: `[Draft "${mark.title}" (id: ${mark.draftId}): the user ${did}]` }];
  }
  // The tool message already says what happened; sent as a user message, the model takes it as a new request.
  if (kwargs.operationResult) return [];
  const clarification = kwargs.clarificationResult as { question: string; answer: string } | undefined;
  if (clarification) {
    return [{ role: 'user', content: `[Clarification: "${clarification.question}" → "${clarification.answer}"]` }];
  }
  const mentions = (kwargs.attachments ?? kwargs.mentions ?? []) as MessageAttachment[];
  const context = mentions
    .map((mention) => {
      const header = `<context name="[${mention.title}] (${mention.contentType}, id: ${mention.id})">`;
      const warning = mention.contentType === 'note' ? lengthWarning(mention.content) : undefined;
      const body = mention.content ? `${header}\n${mention.content}\n</context>` : `${header}\n</context>`;
      return warning ? `${body}\n[${warning}]` : body;
    })
    .join('\n\n');
  const text = message.content as string;
  return [{ role: 'user', content: context ? `${text}\n\n${context}` : text }];
}

function fromMessage(message: BaseMessage): AiMessage[] {
  if (message instanceof HumanMessage) return fromHuman(message);
  if (message instanceof AIMessage) {
    if (message.tool_calls?.length) {
      return [
        {
          role: 'assistant',
          toolCalls: message.tool_calls.map((call) => ({
            id: call.id ?? '',
            name: call.name,
            arguments: JSON.stringify(call.args),
          })),
        },
      ];
    }
    return [{ role: 'assistant', content: message.content as string }];
  }
  if (message instanceof ToolMessage) return [{ role: 'tool', content: message.content as string, toolCallId: message.tool_call_id }];
  return [{ role: 'user', content: message.content as string }];
}

/**
 * The thread as the completion endpoint takes it. A tool call left unanswered, when the user sent a new
 * message instead of answering a review, gets a cancelled answer, as the model's API rejects one without.
 */
export function toServerMessages(messages: BaseMessage[]): AiMessage[] {
  const result: AiMessage[] = [];
  const unanswered = new Set<string>();
  const cancel = () => {
    for (const id of unanswered) result.push({ role: 'tool', content: 'Operation cancelled by user.', toolCallId: id });
    unanswered.clear();
  };
  for (const message of messages.flatMap(fromMessage)) {
    if (message.role === 'assistant' && message.toolCalls?.length) {
      for (const call of message.toolCalls) unanswered.add(call.id);
    } else if (message.role === 'tool' && message.toolCallId) {
      unanswered.delete(message.toolCallId);
    } else {
      cancel();
    }
    result.push(message);
  }
  cancel();
  return result;
}

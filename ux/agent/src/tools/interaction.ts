import { ask } from '../interrupts';
import { defineTool, string } from './define';

// Nothing happens before the interrupt, so running it again on resume is harmless.
export const askUser = defineTool<{ question: string }>(
  'ask_user',
  'Ask the user a clarifying question and wait for their response. ' +
    'Use when intent is ambiguous, existing content conflicts with the request, ' +
    'or more information is needed before proceeding.',
  { type: 'object', properties: { question: string('The question to ask the user') }, required: ['question'] },
  async ({ question }, config) => {
    const answers = ask<string[]>(config, { type: 'clarification', value: [{ question, choices: [] }], call: config.toolCall?.id });
    return answers[0] ?? '';
  },
);

export type StartQuizArgs = {
  topic: string;
  notes?: { id?: string; title: string; content: string }[];
  pageId?: string;
  total: number;
};

// The screen opens the quiz once this has run.
export const startQuiz = defineTool<StartQuizArgs>(
  'start_quiz',
  'Start a quiz session on the given topic. The quiz opens for the user in its own card and asks all the questions — do not ask any here. ' +
    'Call get_notes_by_topic or get_notes_by_deck first with includeContent: true to find relevant notes, then pass the id, title and content of each note here. ' +
    'To quiz on a page the user is viewing, pass its id as pageId instead. With neither, the quiz covers what the user is viewing.',
  {
    type: 'object',
    properties: {
      topic: string('The topic to quiz on'),
      notes: {
        type: 'array',
        description: 'Reference notes from get_notes_by_topic or get_notes_by_deck (pass id, title and content for each)',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, title: { type: 'string' }, content: { type: 'string' } },
          required: ['title', 'content'],
          additionalProperties: false,
        },
      },
      pageId: string('The id of a page to quiz on, from the context'),
      total: { type: 'integer', description: 'Total number of questions' },
    },
    required: ['topic', 'total'],
  },
  async ({ topic, total }) => `Quiz started: ${total} questions on "${topic}".`,
);

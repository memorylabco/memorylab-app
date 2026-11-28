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
    const answers = ask<string[]>(config, { type: 'clarification', value: [{ question, choices: [] }] });
    return answers[0] ?? '';
  },
);

export type StartQuizArgs = { topic: string; notes?: { title: string; content: string }[]; total: number };

// The graph's quiz nodes ask the questions once this has run.
export const startQuiz = defineTool<StartQuizArgs>(
  'start_quiz',
  'Start a quiz session on the given topic. The quiz system asks all questions automatically — do not call any other quiz tools. ' +
    'Call get_notes_by_topic or get_notes_by_deck first with includeContent: true to find relevant notes, then pass title and content for each note here.',
  {
    type: 'object',
    properties: {
      topic: string('The topic to quiz on'),
      notes: {
        type: 'array',
        description: 'Reference notes from get_notes_by_topic or get_notes_by_deck (pass title and content for each)',
        items: {
          type: 'object',
          properties: { title: { type: 'string' }, content: { type: 'string' } },
          required: ['title', 'content'],
          additionalProperties: false,
        },
      },
      total: { type: 'integer', description: 'Total number of questions' },
    },
    required: ['topic', 'total'],
  },
  async ({ topic, total }) => `Quiz started: ${total} questions on "${topic}".`,
);

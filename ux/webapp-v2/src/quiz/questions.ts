import type { Ai } from '../agent/ai';
import type { MarkPoint, Outcome, QuizMaterial, QuizOption, QuizQuestion } from './types';

type Reply = {
  kind?: unknown;
  question?: unknown;
  topic?: unknown;
  sourceId?: unknown;
  answer?: unknown;
  explanation?: unknown;
  options?: { text?: unknown; correct?: unknown; noteId?: unknown; why?: unknown }[];
  card?: { front?: unknown; back?: unknown };
};

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

function shuffle<T>(items: T[]): T[] {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled;
}

/**
 * A question kept from the model's reply. It must come from the material, and its wrong options from the user's own
 * notes: an option that names no note the quiz sent was invented, so it is dropped, and a question left with fewer
 * than two wrong options is not asked.
 */
function kept(reply: Reply, material: QuizMaterial, notes: Set<string>): QuizQuestion | null {
  const source = material.items.find((item) => item.id === reply.sourceId);
  const question = text(reply.question);
  if (!source || !question || !Array.isArray(reply.options)) return null;
  const options = reply.options.filter((option) => text(option?.text));
  const right = options.filter((option) => option.correct === true);
  const wrong = options.filter((option) => option.correct !== true && notes.has(text(option.noteId))).slice(0, 3);
  if (right.length !== 1 || wrong.length < 2) return null;
  const shown: QuizOption[] = [...right, ...wrong].map((option) => ({
    text: text(option.text),
    correct: option.correct === true,
    why: option.correct === true ? '' : text(option.why),
  }));
  const answer = text(reply.answer) || shown.find((option) => option.correct)!.text;
  return {
    kind: reply.kind === 'reason' ? 'reason' : 'fact',
    question,
    topic: text(reply.topic) || question,
    source,
    answer,
    explanation: text(reply.explanation) || answer,
    options: shuffle(shown),
    card: { front: text(reply.card?.front) || question, back: text(reply.card?.back) || answer },
  };
}

/** Asks the model for the quiz's questions on the material, and keeps those its notes bear out. */
export async function writeQuestions(ai: Ai, material: QuizMaterial, signal?: AbortSignal): Promise<QuizQuestion[]> {
  const request = {
    count: material.count,
    material: material.items.map(({ id, title, content }) => ({ id, title, content })),
    otherNotes: material.others,
  };
  const reply = await ai.complete(
    { messages: [{ role: 'user', content: JSON.stringify(request) }], preset: 'quiz-questions' },
    signal,
  );
  const parsed = JSON.parse(reply) as { questions?: Reply[] };
  const notes = new Set([...material.items.map((item) => item.id), ...material.others.map((note) => note.id)]);
  return (Array.isArray(parsed.questions) ? parsed.questions : [])
    .map((question) => kept(question, material, notes))
    .filter((question): question is QuizQuestion => question !== null)
    .slice(0, material.count);
}

const VERDICTS = new Set(['right', 'partly', 'missed']);
const POINTS = new Set(['got', 'missed', 'wrong', 'so']);

/** Has the model mark an answer typed in the user's own words against the question's source. */
export async function markAnswer(
  ai: Ai,
  question: QuizQuestion,
  response: string,
  signal?: AbortSignal,
): Promise<{ outcome: Outcome; points: MarkPoint[] }> {
  const request = {
    question: question.question,
    answer: question.answer,
    explanation: question.explanation,
    note: { title: question.source.title, content: question.source.content },
    response,
  };
  const reply = await ai.complete(
    { messages: [{ role: 'user', content: JSON.stringify(request) }], preset: 'quiz-marking' },
    signal,
  );
  const parsed = JSON.parse(reply) as { verdict?: unknown; points?: { kind?: unknown; text?: unknown }[] };
  if (!VERDICTS.has(parsed.verdict as string)) throw new Error('The marking had no verdict');
  const points = (Array.isArray(parsed.points) ? parsed.points : [])
    .filter((point) => POINTS.has(point?.kind as string) && text(point.text))
    .map((point) => ({ kind: point.kind as MarkPoint['kind'], text: text(point.text) }));
  return { outcome: parsed.verdict as Outcome, points };
}

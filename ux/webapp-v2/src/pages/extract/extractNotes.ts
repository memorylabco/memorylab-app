import type { AuthorisedFetch } from '../../auth/authorisedFetch';

export type Draft = { id: string; title: string; content: string };

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** Asks the content API's insight-extraction preset, as v1's page does, for notes drafted from the text. */
export async function extractNotes(send: AuthorisedFetch, text: string, signal: AbortSignal): Promise<Draft[]> {
  const response = await send('/ai/completion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: text }], preset: 'insight-extraction' }),
    signal,
  });
  if (!response.ok) throw new Error(`insight-extraction failed with ${response.status}`);
  const { text: reply } = (await response.json()) as { text?: unknown };
  const { insights } = JSON.parse(typeof reply === 'string' ? reply : 'null') as { insights?: unknown };
  if (!Array.isArray(insights)) throw new Error('insight-extraction replied without insights');
  return insights
    .filter(
      (insight): insight is { title: string; content: string } => isText(insight?.title) && isText(insight?.content),
    )
    .map((insight) => ({ id: crypto.randomUUID(), title: insight.title.trim(), content: insight.content.trim() }));
}

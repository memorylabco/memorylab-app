// The taxonomy is open until it has had a pedagogy review.
export const RELATION_TYPES = [
  'synonym',
  'antonym',
  'shared_root',
  'cognate',
  'translation',
  'same_domain',
  'collocation',
  'false_friend',
] as const;

export type RelationType = (typeof RELATION_TYPES)[number];

export const MAX_POOL = 2000;
export const RECALL_MAX = 30;
export const RERANK_MAX = 10;
export const CONFIDENCE_THRESHOLD = 0.5;

export interface NoteRef {
  id: string;
  title: string;
}

/** A note whose content has had its links stripped. */
export interface NoteWithContent extends NoteRef {
  content: string;
}

export interface RelatedNoteMatch {
  id: string;
  title: string;
  relationType: RelationType;
  confidence: number;
  explanation: string;
}

export interface RelateResult {
  matches: RelatedNoteMatch[];
  /** Count dropped by the relationTypes filter, which tells "filtered to empty" from "found nothing". */
  filteredOut: number;
}

function formatNote(n: NoteWithContent): string {
  return `### ${n.title}\n${n.content}`;
}

function formatAnchorBlock(anchors: NoteWithContent[], instruction: string): string {
  const label = anchors.length > 1 ? `Anchor notes (${instruction}):` : 'Anchor note:';
  return `${label}\n${anchors.map(formatNote).join('\n\n')}`;
}

/** The user message for the `relate-recall` preset. */
export function buildRecallPrompt(anchors: NoteWithContent[], pool: NoteRef[], relationTypes?: RelationType[]): string {
  const anchorBlock = formatAnchorBlock(anchors, 'find candidates related to ALL of the anchors below');
  const titleList = pool.map((n, i) => `${i}: ${n.title}`).join('\n');
  const requestedLine = relationTypes?.length ? `\n\nRequested relation type(s): ${relationTypes.join(', ')}` : '';
  return `${anchorBlock}\n\nCandidate notes (title only):\n${titleList}${requestedLine}`;
}

/** The user message for the `relate-rerank` preset. */
export function buildRerankPrompt(anchors: NoteWithContent[], survivors: NoteWithContent[]): string {
  const anchorBlock = formatAnchorBlock(anchors, 'each candidate below must relate to ALL of the anchors');
  const candidateList = survivors.map((n, i) => `${i}: ${formatNote(n)}`).join('\n\n');
  return `${anchorBlock}\n\nCandidate notes:\n${candidateList}`;
}

/** The model's JSON reply, or null when it isn't JSON. */
export function parseModelJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Resolves the model's indices against `items`, dropping out-of-range, duplicate and non-integer values. */
export function resolveIndices<T>(rawIndices: unknown, items: T[], cap: number): T[] {
  if (!Array.isArray(rawIndices)) return [];
  const seen = new Set<number>();
  const out: T[] = [];
  for (const idx of rawIndices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= items.length || seen.has(idx)) continue;
    seen.add(idx);
    out.push(items[idx]);
    if (out.length >= cap) break;
  }
  return out;
}

/**
 * Validates the rerank reply, dropping out-of-range indices, unknown relation
 * types, empty explanations and out-of-bounds confidence, with no repair or
 * retry. The relationTypes filter applies only here, to typed results.
 */
export function validateAndFilter(
  raw: unknown,
  survivors: NoteRef[],
  relationTypes: RelationType[] | undefined,
  threshold: number = CONFIDENCE_THRESHOLD,
): RelateResult {
  const rawMatches = (raw as { matches?: unknown })?.matches;
  const items = Array.isArray(rawMatches) ? rawMatches.slice(0, RERANK_MAX) : [];

  const seen = new Set<number>();
  const typed: RelatedNoteMatch[] = [];

  for (const m of items as Array<Record<string, unknown>>) {
    const idx = m?.index;
    if (!Number.isInteger(idx) || (idx as number) < 0 || (idx as number) >= survivors.length || seen.has(idx as number)) continue;

    const relationType = m.relationType;
    if (!(RELATION_TYPES as readonly string[]).includes(relationType as string)) continue;

    const explanation = typeof m.explanation === 'string' ? m.explanation.trim() : '';
    if (!explanation) continue;

    const confidence = m.confidence;
    if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) continue;

    seen.add(idx as number);
    const survivor = survivors[idx as number];
    typed.push({
      id: survivor.id,
      title: survivor.title,
      relationType: relationType as RelationType,
      confidence,
      explanation,
    });
  }

  const aboveThreshold = typed.filter((m) => m.confidence >= threshold);
  const final = relationTypes?.length ? aboveThreshold.filter((m) => relationTypes.includes(m.relationType)) : aboveThreshold;

  return {
    matches: final.sort((a, b) => b.confidence - a.confidence),
    filteredOut: relationTypes?.length ? aboveThreshold.length - final.length : 0,
  };
}

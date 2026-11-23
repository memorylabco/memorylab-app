import { describe, it, expect } from 'vitest';
import { resolveIndices, validateAndFilter, RERANK_MAX } from './relatedNotes';

// ---------------------------------------------------------------------------
// resolveIndices
// ---------------------------------------------------------------------------

describe('resolveIndices', () => {
    const items = ['a', 'b', 'c'];

    it('drops out-of-range indices without throwing', () => {
        expect(resolveIndices([0, 5, -1, 2], items, 30)).toEqual(['a', 'c']);
    });

    it('drops duplicate indices', () => {
        expect(resolveIndices([0, 0, 1], items, 30)).toEqual(['a', 'b']);
    });

    it('drops non-integer values', () => {
        expect(resolveIndices([0, 1.5, '2' as unknown as number, null], items, 30)).toEqual(['a']);
    });

    it('caps at the given limit', () => {
        expect(resolveIndices([0, 1, 2], items, 2)).toEqual(['a', 'b']);
    });

    it('returns [] for non-array input', () => {
        expect(resolveIndices(undefined, items, 30)).toEqual([]);
        expect(resolveIndices(null, items, 30)).toEqual([]);
        expect(resolveIndices('not an array', items, 30)).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// validateAndFilter (Stage 3)
// ---------------------------------------------------------------------------

describe('validateAndFilter', () => {
    const survivors = [
        { id: 'note-templado', title: 'Templado' },
        { id: 'note-frio', title: 'Frío' },
    ];

    it('returns empty matches when the model returns an empty array (empty set works)', () => {
        const result = validateAndFilter({ matches: [] }, survivors, undefined);
        expect(result).toEqual({ matches: [], filteredOut: 0 });
    });

    it('returns empty matches when raw is malformed', () => {
        expect(validateAndFilter(null, survivors, undefined)).toEqual({ matches: [], filteredOut: 0 });
        expect(validateAndFilter({}, survivors, undefined)).toEqual({ matches: [], filteredOut: 0 });
        expect(validateAndFilter({ matches: 'oops' }, survivors, undefined)).toEqual({ matches: [], filteredOut: 0 });
    });

    it('drops out-of-range indices without error (bad index tolerated)', () => {
        const raw = { matches: [{ index: 99, relationType: 'synonym', confidence: 0.9, explanation: 'x' }] };
        expect(validateAndFilter(raw, survivors, undefined)).toEqual({ matches: [], filteredOut: 0 });
    });

    it('rejects an unknown relationType instead of coercing it', () => {
        const raw = { matches: [{ index: 0, relationType: 'made_up_type', confidence: 0.9, explanation: 'x' }] };
        expect(validateAndFilter(raw, survivors, undefined)).toEqual({ matches: [], filteredOut: 0 });
    });

    it('drops empty or whitespace-only explanations', () => {
        const raw = { matches: [{ index: 0, relationType: 'synonym', confidence: 0.9, explanation: '   ' }] };
        expect(validateAndFilter(raw, survivors, undefined)).toEqual({ matches: [], filteredOut: 0 });
    });

    it('drops confidence outside [0,1]', () => {
        const raw = { matches: [{ index: 0, relationType: 'synonym', confidence: 1.4, explanation: 'x' }] };
        expect(validateAndFilter(raw, survivors, undefined)).toEqual({ matches: [], filteredOut: 0 });
    });

    it('drops confidence below the threshold', () => {
        const raw = { matches: [{ index: 0, relationType: 'synonym', confidence: 0.2, explanation: 'x' }] };
        expect(validateAndFilter(raw, survivors, undefined, 0.5)).toEqual({ matches: [], filteredOut: 0 });
    });

    it('synonym filter leaks no antonyms, and reports filteredOut (filtered-empty !== found-nothing)', () => {
        // caliente/frío regression: Stage 2 correctly classifies frío as an antonym.
        const raw = {
            matches: [{ index: 1, relationType: 'antonym', confidence: 0.9, explanation: 'Frío means cold, the opposite of caliente.' }],
        };
        const result = validateAndFilter(raw, survivors, ['synonym']);
        expect(result.matches).toEqual([]);
        expect(result.filteredOut).toBe(1);
    });

    it('keeps matches of the requested type', () => {
        const raw = {
            matches: [{ index: 0, relationType: 'synonym', confidence: 0.8, explanation: 'Templado also means mild/warm.' }],
        };
        const result = validateAndFilter(raw, survivors, ['synonym']);
        expect(result.matches).toHaveLength(1);
        expect(result.matches[0].id).toBe('note-templado');
        expect(result.filteredOut).toBe(0);
    });

    it('resolves duplicate titles to distinct ids with no collision', () => {
        const dupTitleSurvivors = [
            { id: 'note-1', title: 'Casa' },
            { id: 'note-2', title: 'Casa' },
        ];
        const raw = {
            matches: [
                { index: 0, relationType: 'synonym', confidence: 0.9, explanation: 'a' },
                { index: 1, relationType: 'shared_root', confidence: 0.8, explanation: 'b' },
            ],
        };
        const result = validateAndFilter(raw, dupTitleSurvivors, undefined);
        expect(result.matches.map((m) => m.id)).toEqual(expect.arrayContaining(['note-1', 'note-2']));
        expect(new Set(result.matches.map((m) => m.id)).size).toBe(2);
    });

    it('sorts final matches by confidence descending', () => {
        const threeSurvivors = [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
            { id: 'c', title: 'C' },
        ];
        const raw = {
            matches: [
                { index: 0, relationType: 'synonym', confidence: 0.6, explanation: 'x' },
                { index: 1, relationType: 'synonym', confidence: 0.95, explanation: 'y' },
                { index: 2, relationType: 'synonym', confidence: 0.7, explanation: 'z' },
            ],
        };
        const result = validateAndFilter(raw, threeSurvivors, undefined);
        expect(result.matches.map((m) => m.id)).toEqual(['b', 'c', 'a']);
    });

    it('caps at RERANK_MAX before validating', () => {
        const manySurvivors = Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, title: `Note ${i}` }));
        const raw = {
            matches: manySurvivors.map((_, i) => ({ index: i, relationType: 'synonym', confidence: 0.9, explanation: 'x' })),
        };
        const result = validateAndFilter(raw, manySurvivors, undefined);
        expect(result.matches).toHaveLength(RERANK_MAX);
    });
});


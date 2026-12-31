const DONE: Record<string, string> = {
  'Searching notes...': 'Searched your notes',
  'Fetching topics...': 'Read your topics',
  'Fetching decks...': 'Read your decks',
  'Fetching pages...': 'Read your pages',
  'Fetching notes...': 'Read your notes',
  'Fetching note...': 'Read a note',
  'Fetching tags...': 'Read your tags',
  'Finding related notes...': 'Looked for related notes',
};

/** The run in flight: what it has written of its answer, and before it, between its tools, and the steps it has taken. */
export type Working = { before: string; text: string; steps: string[]; current: string };

export const starting: Working = { before: '', text: '', steps: [], current: 'Thinking' };

/** Follows a run through its callbacks, giving `show` where it is at each change. */
export function followRun(show: (working: Working) => void) {
  let working = starting;
  let tool = '';
  const update = (changes: Partial<Working>) => show((working = { ...working, ...changes }));
  return {
    now: () => working,
    onToken: (token: string) => update({ text: working.text + token, current: 'Writing the answer' }),
    onStatus(status: string) {
      if (status === 'Thinking...') update({ before: working.before + working.text, text: '', current: 'Thinking' });
      else {
        tool = status;
        update({ current: status.replace(/\.\.\.$/, '') });
      }
    },
    onToolEnd(_name: string, ok: boolean) {
      const done = DONE[tool];
      update({ steps: ok && done && working.steps.at(-1) !== done ? [...working.steps, done] : working.steps, current: 'Thinking' });
    },
  };
}

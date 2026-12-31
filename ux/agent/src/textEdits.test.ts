import { describe, expect, it } from 'vitest';

import { textEdits } from './textEdits';

const changed = (before: string, after: string) => textEdits(before, after)!.filter((edit) => edit.kind !== 'same');
const unchanged = (before: string, after: string) =>
  textEdits(before, after)!
    .filter((edit) => edit.kind === 'same')
    .map((edit) => edit.text)
    .join('');

describe('the words an edit changes', () => {
  it('show a note link that loses the note it links to', () => {
    expect(changed('See [[n1|Sleep]] for details.', 'See [[Sleep]] for details.')).toEqual([{ kind: 'removed', text: 'n1|' }]);
  });

  it('show a note link that changes the note it links to', () => {
    expect(changed('See [[n1|Sleep]] for details.', 'See [[n2|Sleep]] for details.')).toEqual([
      { kind: 'removed', text: 'n1' },
      { kind: 'added', text: 'n2' },
    ]);
  });

  it('leave the id out of a note link that stays as it was', () => {
    expect(unchanged('See [[n1|Sleep]] for two details.', 'See [[n1|Sleep]] for three details.')).toBe('See [[Sleep]] for  details.');
  });

  it('leave the id out of a note link in a nested list', () => {
    expect(unchanged('1. Read\n    - [[n1|Sleep]] two times', '1. Read\n    - [[n1|Sleep]] three times')).toContain('- [[Sleep]]');
  });

  it.each([
    ['a code span', 'Type `[[red|x]]` in the box two times.', 'Type `[[red|x]]` in the box three times.'],
    ['a code block', '```\n[[red|x]]\n```\n\nRun it two times.', '```\n[[red|x]]\n```\n\nRun it three times.'],
    ['indented code', '    [[red|x]]\n\nRun it two times.', '    [[red|x]]\n\nRun it three times.'],
  ])('keep text written like a link in %s as it is', (_, before, after) => {
    expect(unchanged(before, after)).toContain('[[red|x]]');
  });
});

it('marks the words changed in a short note whose link takes up most of it', () => {
  const link = '[[f7a3b2c1-4a5b-4c6d-8e9f-123456789abc|My Note]]';

  expect(textEdits(`See ${link}. The tidal current stops.`, `See ${link}. The tidal current pauses.`)).toEqual([
    { kind: 'same', text: 'See [[My Note]]. The tidal current ' },
    { kind: 'removed', text: 'stops' },
    { kind: 'added', text: 'pauses' },
    { kind: 'same', text: '.' },
  ]);
});

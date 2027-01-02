import { expect, test } from 'vitest';

import { aiAnswer, answerAi, mayUseAi } from './aiUse';
import { changeAiMode } from './aiMode';
import { documentsToPush, settings } from './content';
import { openDatabase } from './test/nodeDatabase';

const userId = 'uid-1';
let opened = 0;
const device = () => openDatabase(`ai-use-${++opened}.db`);

test('someone who was never asked has no answer, and AI may be used', async () => {
  const db = await device();

  expect(aiAnswer(db, userId)).toBeUndefined();
  expect(mayUseAi(db, userId)).toBe(true);
});

test.each([true, false])('an answer of %s is read back, to be uploaded, and leaves the other settings', async (answer) => {
  const db = await device();
  changeAiMode(db, userId, 'autopilot');

  answerAi(db, userId, answer);

  expect(aiAnswer(db, userId)).toBe(answer);
  expect(mayUseAi(db, userId)).toBe(answer);
  expect(settings(db, userId)).toMatchObject({ aiMode: 'autopilot', useAi: answer });
  expect(documentsToPush(db, userId)).toContainEqual(expect.objectContaining({ useAi: answer }));
});

test('one person’s answer isn’t another’s', async () => {
  const db = await device();

  answerAi(db, userId, false);

  expect(aiAnswer(db, 'uid-2')).toBeUndefined();
});

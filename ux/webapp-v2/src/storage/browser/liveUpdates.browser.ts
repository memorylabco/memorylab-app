import { expect, note, test } from './fixtures';

test("a write in any tab makes every tab's screen read again", async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  await expect(a.notes).toHaveText('0');
  await expect(b.notes).toHaveText('0');

  await a.write('createNote', 'alice', 'from-a', note('From the holder'));

  await expect(a.notes).toHaveText('1');
  await expect(b.notes).toHaveText('1');

  await b.write('createNote', 'alice', 'from-b', note('From the other tab'));

  await expect(a.notes).toHaveText('2');
  await expect(b.notes).toHaveText('2');
});

test("a tab's screen reads again after a write in the tab that took the database from it", async ({ tabs }) => {
  const a = await tabs.open({ hidden: true });
  await a.holds();
  await expect(a.notes).toHaveText('0');
  const b = await tabs.open();
  await b.holds();

  await b.write('createNote', 'alice', 'from-b', note('From the new holder'));

  await expect(a.notes).toHaveText('1');
});

test("the Study AI's checkpoint writes make no tab read again, as no screen shows them", async ({ tabs }) => {
  const a = await tabs.open();
  await a.holds();
  const b = await tabs.open({ hidden: true });
  const checkpoint = { threadId: 't1', namespace: 'quiz:1', checkpointId: 'cp-1', checkpoint: '{}', metadata: '{}' };
  const write = { threadId: 't1', checkpointId: 'cp-1', taskId: 'task', idx: 0, channel: 'messages', type: 'json', value: '[]' };

  await a.write('saveAgentCheckpoint', 'alice', checkpoint);
  await b.write('saveAgentCheckpointWrites', 'alice', [write]);
  await b.write('deleteAgentThread', 'alice', 't1');
  // Messages between tabs arrive in order, so the earlier writes' would be here before this one's.
  await a.write('createNote', 'alice', 'n1', note('After the checkpoints'));

  await expect.poll(() => b.changes()).toBe(1);
  expect(await a.changes()).toBe(1);
});

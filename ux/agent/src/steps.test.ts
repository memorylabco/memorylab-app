import { expect, it } from 'vitest';

import { followRun, type Working } from './steps';
import { streamReply } from './test/fakeAiEndpoint';
import { agent, reply, seedNote, startThread, useAgentHarness } from './test/harness';

useAgentHarness();

it('says it looked for related notes, not that it found some, when there are none', async () => {
  const id = seedNote({ title: 'Osmosis' });
  reply('/ai/completion/stream', streamReply({ toolCalls: [{ id: 'call_1', name: 'find_related_notes', arguments: JSON.stringify({ anchorIds: [id] }) }] }));
  reply('/ai/completion/stream', streamReply({ content: 'None.' }));
  const shown: Working[] = [];

  await agent.sendMessage('Which notes relate to Osmosis?', await startThread(), followRun((working) => shown.push(working)));

  expect(shown.map((working) => working.current)).toContain('Finding related notes');
  expect(shown.at(-1)!.steps).toEqual(['Looked for related notes']);
});

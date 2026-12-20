import type { RunnableConfig } from '@langchain/core/runnables';
import {
  BaseCheckpointSaver,
  type ChannelVersions,
  type Checkpoint,
  type CheckpointMetadata,
  type CheckpointPendingWrite,
  type CheckpointTuple,
  type PendingWrite,
} from '@langchain/langgraph-checkpoint';

import type { AgentContext } from './context';
import { signedInUser } from './context';

type Serialized = { type: string; data: number[] };

// The extension stores each blob as JSON of its type and its bytes, and a thread syncs in that shape.
const encode = ([type, bytes]: [string, Uint8Array]) => JSON.stringify({ type, data: Array.from(bytes) } satisfies Serialized);

/**
 * Keeps a thread's own checkpoint on its `thread` document, which syncs, and its subgraphs' checkpoints
 * and every pending write in tables that stay in this browser.
 */
export class StorageCheckpointSaver extends BaseCheckpointSaver {
  constructor(private readonly context: AgentContext) {
    super();
  }

  private async decode(json: string): Promise<any> {
    const { type, data } = JSON.parse(json) as Serialized;
    return this.serde.loadsTyped(type, Uint8Array.from(data));
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const namespace = (config.configurable?.checkpoint_ns as string | undefined) ?? '';
    const userId = this.context.userId();
    if (!threadId || !userId) return undefined;

    const stored = await this.stored(userId, threadId, namespace);
    if (!stored) return undefined;
    const writes = await this.context.storage.read('agentCheckpointWrites', userId, threadId, stored.checkpointId);
    const pendingWrites = await Promise.all(
      writes.map(
        async (write) =>
          [write.taskId, write.channel, await this.serde.loadsTyped(write.type, Uint8Array.from(JSON.parse(write.value)))] as CheckpointPendingWrite,
      ),
    );
    return {
      config: { configurable: { thread_id: threadId, checkpoint_ns: namespace, checkpoint_id: stored.checkpointId } },
      checkpoint: (await this.decode(stored.checkpoint)) as Checkpoint,
      metadata: (stored.metadata ? await this.decode(stored.metadata) : {}) as CheckpointMetadata,
      pendingWrites,
    };
  }

  private async stored(userId: string, threadId: string, namespace: string) {
    if (namespace !== '') return this.context.storage.read('agentCheckpoint', userId, threadId, namespace);
    const thread = await this.context.storage.read('getDocument', userId, threadId);
    if (thread?.contentType !== 'thread' || !thread.checkpoint || !thread.checkpointId) return undefined;
    return {
      checkpointId: thread.checkpointId as string,
      checkpoint: thread.checkpoint as string,
      metadata: thread.checkpointMetadata as string | undefined,
    };
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
    _newVersions: ChannelVersions,
  ): Promise<RunnableConfig> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const namespace = (config.configurable?.checkpoint_ns as string | undefined) ?? '';
    if (!threadId) throw new Error('thread_id is required in config');
    const userId = signedInUser(this.context);

    const saved = {
      checkpointId: checkpoint.id,
      checkpoint: encode(await this.serde.dumpsTyped(checkpoint)),
      metadata: encode(await this.serde.dumpsTyped(metadata)),
    };
    if (namespace === '') {
      await this.context.storage.write('saveThreadCheckpoint', userId, threadId, {
        checkpointId: saved.checkpointId,
        checkpoint: saved.checkpoint,
        checkpointMetadata: saved.metadata,
      });
    } else {
      await this.context.storage.write('saveAgentCheckpoint', userId, { threadId, namespace, ...saved });
    }
    return { configurable: { thread_id: threadId, checkpoint_ns: namespace, checkpoint_id: checkpoint.id } };
  }

  async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string): Promise<void> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const checkpointId = config.configurable?.checkpoint_id as string | undefined;
    if (!threadId || !checkpointId) throw new Error('thread_id and checkpoint_id are required in config');
    const rows = await Promise.all(
      writes.map(async ([channel, value], idx) => {
        const [type, bytes] = await this.serde.dumpsTyped(value);
        return { threadId, checkpointId, taskId, idx, channel: String(channel), type, value: JSON.stringify(Array.from(bytes)) };
      }),
    );
    await this.context.storage.write('saveAgentCheckpointWrites', signedInUser(this.context), rows);
  }

  // Only the latest checkpoint of each namespace is kept.
  async *list(config: RunnableConfig): AsyncGenerator<CheckpointTuple> {
    const tuple = await this.getTuple(config);
    if (tuple) yield tuple;
  }

  async deleteThread(threadId: string): Promise<void> {
    await this.context.storage.write('deleteAgentThread', signedInUser(this.context), threadId);
  }
}

import { RxJsonSchema } from 'rxdb';

/**
 * Checkpoint store document — one per (threadId, checkpointNs).
 * Used for subgraph namespace checkpoints (checkpointNs != "").
 * Root namespace checkpoints (checkpointNs = "") remain on the thread document.
 * Local-only: not synced to the server.
 */
export interface CheckpointStoreDocument {
    id: string;                     // Composite: threadId|checkpointNs
    threadId: string;
    checkpointNs: string;
    checkpointId: string;
    checkpoint: string;             // Serialized checkpoint blob
    checkpointMetadata: string;     // Serialized metadata blob
}

export const checkpointStoreSchema: RxJsonSchema<CheckpointStoreDocument> = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: { type: 'string', maxLength: 350 },
        threadId: { type: 'string', maxLength: 100 },
        checkpointNs: { type: 'string', maxLength: 200 },
        checkpointId: { type: 'string', maxLength: 100 },
        checkpoint: { type: 'string' },
        checkpointMetadata: { type: 'string' },
    },
    required: ['id', 'threadId', 'checkpointNs', 'checkpointId', 'checkpoint', 'checkpointMetadata'],
    indexes: ['threadId'],
};

/**
 * Pending writes document for intermediate state
 */
export interface CheckpointWriteDocument {
    id: string;                     // Composite: threadId|checkpointId|taskId|idx
    threadId: string;
    checkpointId: string;
    taskId: string;
    idx: number;
    channel: string;
    type: string;
    value: string;                  // Serialized value (JSON string)
}

/**
 * RxDB schema for checkpoint writes collection
 */
export const checkpointWriteSchema: RxJsonSchema<CheckpointWriteDocument> = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 300
        },
        threadId: {
            type: 'string',
            maxLength: 100
        },
        checkpointId: {
            type: 'string',
            maxLength: 100
        },
        taskId: {
            type: 'string',
            maxLength: 100
        },
        idx: {
            type: 'integer',
            minimum: 0
        },
        channel: {
            type: 'string',
            maxLength: 100
        },
        type: {
            type: 'string',
            maxLength: 50
        },
        value: {
            type: 'string'
        }
    },
    required: ['id', 'threadId', 'checkpointId', 'taskId', 'idx', 'channel', 'type', 'value'],
    indexes: [['threadId', 'checkpointId']]
};

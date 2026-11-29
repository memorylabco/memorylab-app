import type { ContentDocument } from '@memorylab/core';

type BaseField = keyof {
  [K in keyof ContentDocument as string extends K ? never : K]: unknown;
};

/**
 * RxDB schema for the unified content collection.
 * Only base fields are defined; type-specific fields are stored as
 * additional properties (JSON Schema defaults to allowing them when
 * additionalProperties is omitted).
 *
 * Not typed as RxJsonSchema<ContentDocument> because RxDB's type
 * enforces additionalProperties: false, which conflicts with our
 * mixed-type storage requirement.
 */
export const contentSchema = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 100 },
    userId: { type: 'string', maxLength: 100 },
    contentType: { type: 'string', maxLength: 50 },
    createdAt: { type: 'number', minimum: 0 },
    updatedAt: { type: 'number', minimum: 0 },
    _deleted: { type: 'boolean' },
  } satisfies Record<BaseField, object>,
  required: ['id', 'contentType', 'updatedAt'] satisfies BaseField[],
};

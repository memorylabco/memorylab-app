import { Validator, type Schema } from '@cfworker/json-schema';
import type { RunnableConfig } from '@langchain/core/runnables';
import { tool, type ToolRunnableConfig } from '@langchain/core/tools';

import type { ToolDefinition } from '../ai';

export type JsonSchema = { type: 'object'; properties: Record<string, unknown>; required?: string[] };

/** A tool the agent runs, and the definition the model is offered for it. */
export type AgentTool = {
  name: string;
  /** Checks the arguments against the schema, then runs; given a tool call, it answers with a ToolMessage. */
  run: { invoke(input: unknown, config?: RunnableConfig): Promise<unknown> };
  /** Whether the schema refuses these arguments, as `run` would before running. */
  refuses(args: unknown): boolean;
  definition: ToolDefinition;
};

/** One JSON Schema both checks the model's arguments and tells the model what to send. */
export function defineTool<A>(
  name: string,
  description: string,
  schema: JsonSchema,
  run: (args: A, config: ToolRunnableConfig) => Promise<string>,
): AgentTool {
  const parameters = { ...schema, additionalProperties: false };
  // LangChain checks a JSON Schema tool's input with this same library.
  const validator = new Validator(parameters as Schema);
  return {
    name,
    refuses: (args) => !validator.validate(args).valid,
    run: tool((args: unknown, config: ToolRunnableConfig) => run(args as A, config), { name, description, schema: parameters }) as AgentTool['run'],
    definition: { name, description, parameters: JSON.stringify(parameters) },
  };
}

export const string = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) });
export const boolean = (description: string) => ({ type: 'boolean', description });
export const strings = (description: string) => ({ type: 'array', items: { type: 'string' }, description });

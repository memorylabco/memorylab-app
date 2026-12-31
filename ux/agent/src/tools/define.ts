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
  /** Why these arguments can't be put to the user, if they can't: the schema refuses them, or they have a problem. */
  refusal(args: unknown): Promise<string | undefined>;
  definition: ToolDefinition;
};

/**
 * One JSON Schema both checks the model's arguments and tells the model what to send. `problem` says what else is wrong
 * with a change the schema takes. It is asked before the user is, and not again once they have approved it.
 */
export function defineTool<A>(
  name: string,
  description: string,
  schema: JsonSchema,
  run: (args: A, config: ToolRunnableConfig) => Promise<string>,
  problem: (args: A) => Promise<string | undefined> = async () => undefined,
): AgentTool {
  const parameters = { ...schema, additionalProperties: false };
  const validator = new Validator(parameters as Schema);
  const invalid = (args: unknown) => {
    const { valid, errors } = validator.validate(args);
    return valid ? undefined : [...new Set(errors.map(({ error }) => error))].join(' ');
  };
  const checked = tool((args: unknown, config: ToolRunnableConfig) => run(args as A, config), { name, description, schema: parameters }) as AgentTool['run'];
  return {
    name,
    refusal: async (args) => invalid(args) ?? problem(args as A),
    run: {
      // LangChain checks the arguments too, but doesn't say what is wrong with them.
      invoke: async (input, config) => {
        const call = input as { type?: string; args?: unknown } | undefined;
        const wrong = invalid(call?.type === 'tool_call' ? call.args : input);
        if (wrong) throw new Error(wrong);
        return checked.invoke(input, config);
      },
    },
    definition: { name, description, parameters: JSON.stringify(parameters) },
  };
}

export const string = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) });
/** An id, or null. The model has to choose one, as a field it may leave out is one it forgets. */
export const idOrNull = (description: string) => ({ type: ['string', 'null'], minLength: 1, description });
export const stringOrNull = (description: string) => ({ type: ['string', 'null'], description });
export const boolean = (description: string) => ({ type: 'boolean', description });
export const strings = (description: string) => ({ type: 'array', items: { type: 'string' }, description });

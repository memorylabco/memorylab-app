import type { RunnableConfig } from '@langchain/core/runnables';
import { AsyncLocalStorageProviderSingleton } from '@langchain/core/singletons';
import { interrupt } from '@langchain/langgraph';

import { AsyncLocalStorage } from './asyncLocalStorageShim';
import type { InterruptPayload } from './types';

// LangGraph's browser build, unlike its Node one, sets up no AsyncLocalStorage, so interrupt() would find no run.
AsyncLocalStorageProviderSingleton.initializeGlobalInstance(new AsyncLocalStorage());

// The browser has no AsyncLocalStorage, and its stand-in holds one value for every run, which an await
// elsewhere can change. interrupt() reads its run from it, so each call sets the step's own config just for itself.

/** Stops the graph for the user to answer, as interrupt() does, with the config of the step that asks. */
export function ask<T>(config: RunnableConfig, payload: InterruptPayload): T {
  return AsyncLocalStorageProviderSingleton.runWithConfig(config, () => interrupt(payload)) as T;
}

/** Runs outside any earlier run, which a new one would otherwise take as its parent. */
export function outsideAnyRun<T>(work: () => Promise<T>): Promise<T> {
  return AsyncLocalStorageProviderSingleton.getInstance().run(undefined, work);
}

/** How many answers the step running has been given, counting those to its earlier questions. */
export function answersGiven(config: RunnableConfig): number {
  // LangGraph gives a step its answers here, and exports no name for it.
  const step = config.configurable?.__pregel_scratchpad as { resume?: unknown[] } | undefined;
  return step?.resume?.length ?? 0;
}

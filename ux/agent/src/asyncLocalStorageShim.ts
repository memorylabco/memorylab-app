/**
 * Stands in for `node:async_hooks` in the browser, where LangGraph's `interrupt()` finds its run's config
 * through AsyncLocalStorage. It holds one store, so it is right only while one run goes at a time.
 */
export class AsyncLocalStorage<T> {
  private store: T | undefined = undefined;

  run<R>(store: T, fn: (...args: unknown[]) => R, ...args: unknown[]): R {
    const previous = this.store;
    this.store = store;
    try {
      const result = fn(...args);
      if (result instanceof Promise) {
        return result.finally(() => {
          this.store = previous;
        }) as unknown as R;
      }
      this.store = previous;
      return result;
    } catch (error) {
      this.store = previous;
      throw error;
    }
  }

  getStore(): T | undefined {
    return this.store;
  }

  enterWith(store: T): void {
    this.store = store;
  }

  disable(): void {}
}

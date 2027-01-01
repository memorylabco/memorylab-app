import { layoutInFrames, type LayoutCommand, type LayoutReport, type LayoutRunner } from '@memorylab/core';

/** Runs a graph's layout in a worker, or in the page's own frames where the worker can't be loaded, as offline. */
export function layoutInWorker(): LayoutRunner & { end(): void } {
  let inPage: LayoutRunner | null = null;
  let arrived: LayoutReport | null = null;
  // What the worker was told before it first reported, for the page to start from if the worker never loads.
  let unheard: LayoutCommand[] | null = [];

  function runInPage() {
    if (!unheard) return;
    inPage = layoutInFrames(() => performance.now());
    for (const command of unheard) inPage.tell(command);
    unheard = null;
  }

  // jsdom has no workers.
  const worker = typeof Worker === 'undefined' ? null : new Worker(new URL('./layoutWorker.ts', import.meta.url), { type: 'module', name: 'graph layout' });
  if (!worker) runInPage();
  else {
    worker.onerror = runInPage;
    worker.onmessage = ({ data }: MessageEvent<LayoutReport>) => {
      unheard = null;
      arrived = data;
    };
  }

  return {
    tell(command) {
      if (inPage) return inPage.tell(command);
      unheard?.push(command);
      worker!.postMessage(command);
    },
    latest: (time) => (inPage ? inPage.latest(time) : arrived),
    end: () => worker?.terminate(),
  };
}

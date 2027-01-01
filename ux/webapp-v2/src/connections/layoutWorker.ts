import { graphLayout, layoutStepMs, type LayoutCommand, type LayoutReport } from '@memorylab/core/graphLayout';

const scope = self as unknown as {
  postMessage(report: LayoutReport, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<LayoutCommand>) => void) | null;
};

const now = () => performance.now();
const layout = graphLayout(now);
let timer: ReturnType<typeof setInterval> | undefined;
let stepped = 0;

function step() {
  const time = now();
  layout.step(time - stepped, layoutStepMs);
  stepped = time;
  const report = layout.report();
  scope.postMessage(report, [report.points.buffer]);
  if (layout.settling) return;
  clearInterval(timer);
  timer = undefined;
}

scope.onmessage = ({ data }) => {
  layout.tell(data);
  if (!layout.settling || timer !== undefined) return;
  stepped = now();
  timer = setInterval(step, layoutStepMs);
};

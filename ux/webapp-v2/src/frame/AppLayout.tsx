import { Frame } from './Frame';
import { useFrameData } from './frameData';

export function AppLayout() {
  return <Frame data={useFrameData()} />;
}

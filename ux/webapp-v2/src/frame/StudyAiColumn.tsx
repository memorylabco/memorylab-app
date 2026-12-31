import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** Study AI's place beside the screen, from the top bar, or the top of the window once that has scrolled away, down. */
export function StudyAiColumn({ children }: { children: ReactNode }) {
  const column = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      panel.current!.style.top = `${Math.max(0, column.current!.getBoundingClientRect().top)}px`;
    };
    place();
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    // A banner coming or going above the top bar moves the column without a scroll.
    const watcher = new ResizeObserver(place);
    watcher.observe(document.body);
    return () => {
      window.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
      watcher.disconnect();
    };
  }, []);

  return (
    <div ref={column} className="frame-study-ai">
      <div ref={panel} className="frame-study-ai-panel">
        {children}
      </div>
    </div>
  );
}

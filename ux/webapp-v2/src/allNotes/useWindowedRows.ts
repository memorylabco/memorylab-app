import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

// Rows drawn beyond each edge of the window, so a fast scroll doesn't show blank space first.
const overscan = 12;

export type RowWindow = { start: number; end: number; rowHeight: number };

/**
 * The rows of a long table that are near the window, as the page scrolls. Rows are measured from the first one drawn,
 * so every row must be as tall as it.
 */
export function useWindowedRows(count: number, estimatedHeight: number): [RefObject<HTMLTableSectionElement | null>, RowWindow] {
  const body = useRef<HTMLTableSectionElement>(null);
  const [rows, setRows] = useState<RowWindow>({
    start: 0,
    end: Math.min(count, Math.ceil(window.innerHeight / estimatedHeight) + overscan),
    rowHeight: estimatedHeight,
  });

  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const element = body.current;
      if (!element) return;
      const drawn = element.querySelector<HTMLElement>('tr[data-row]');
      const rowHeight = drawn?.getBoundingClientRect().height || estimatedHeight;
      const top = element.getBoundingClientRect().top;
      const start = Math.min(count, Math.max(0, Math.floor(-top / rowHeight) - overscan));
      const end = Math.min(count, Math.max(start, Math.ceil((window.innerHeight - top) / rowHeight) + overscan));
      setRows((last) =>
        last.start === start && last.end === end && last.rowHeight === rowHeight ? last : { start, end, rowHeight },
      );
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [count, estimatedHeight]);

  return [body, rows];
}

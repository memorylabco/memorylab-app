import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Holds something that can be wider than the text around it, which then scrolls, by keyboard too. */
export function Scroller({ as: Tag, className, children }: { as: 'div' | 'span'; className: string; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(false);

  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => setWide(element.scrollWidth > element.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [children]);

  return (
    <Tag ref={box as never} className={`formatted-scroller ${className}`} tabIndex={wide ? 0 : undefined}>
      {children}
    </Tag>
  );
}

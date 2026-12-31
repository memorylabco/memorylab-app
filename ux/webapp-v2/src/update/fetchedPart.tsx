import { useEffect, useRef, useState, type ComponentType } from 'react';

/**
 * A component whose code is fetched the first time it shows. Unlike React's `lazy`, it tells its screen when that
 * fails, instead of taking the app down with it, and fetches again the next time.
 */
export function fetchedPart<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let fetched: ComponentType<Props> | undefined;
  return function FetchedPart({ onUnfetched, ...props }: Props & { onUnfetched: () => void }) {
    const [Part, setPart] = useState<ComponentType<Props> | undefined>(() => fetched);
    const failed = useRef(onUnfetched);
    failed.current = onUnfetched;
    useEffect(() => {
      if (fetched) return;
      let left = false;
      load().then(
        (part) => {
          fetched = part;
          if (!left) setPart(() => part);
        },
        () => !left && failed.current(),
      );
      return () => {
        left = true;
      };
    }, []);
    return Part ? <Part {...(props as unknown as Props)} /> : null;
  };
}

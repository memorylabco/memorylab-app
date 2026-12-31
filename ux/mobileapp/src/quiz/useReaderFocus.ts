import { useEffect, useRef } from 'react';
import { AccessibilityInfo, type HostInstance } from 'react-native';

/** Takes a screen reader to the view given the ref each time `place` changes, and on opening when `atOnce`. */
export function useReaderFocus(place: string, atOnce: boolean) {
  const view = useRef<HostInstance>(null);
  const waiting = useRef(!atOnce);
  useEffect(() => {
    if (!waiting.current && view.current) AccessibilityInfo.sendAccessibilityEvent(view.current, 'focus');
    waiting.current = false;
  }, [place]);
  return view;
}

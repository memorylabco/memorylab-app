import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/** Calls `onBack` in place of what Android's back button or gesture would do, while there is an `onBack`. */
export function useAndroidBack(onBack: (() => void) | undefined) {
  const latest = useRef(onBack);
  latest.current = onBack;
  const handles = onBack !== undefined;
  useEffect(() => {
    if (!handles) return;
    const pressed = BackHandler.addEventListener('hardwareBackPress', () => {
      latest.current?.();
      return true;
    });
    return () => pressed.remove();
  }, [handles]);
}

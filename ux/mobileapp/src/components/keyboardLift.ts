import { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, Keyboard, Platform, type KeyboardEvent, type KeyboardMetrics, type LayoutChangeEvent } from 'react-native';

type Box = { y: number; height: number };

/**
 * How far a view must pad its bottom to keep its content above the keyboard. `view` is laid out in `container`,
 * which must reach the bottom of the window.
 */
export function keyboardLift(keyboard: KeyboardMetrics | null, windowHeight: number, container: { height: number }, view: Box): number {
  if (!keyboard) return 0;
  // React Native puts a sheet's top at the window's, though it sits lower, so measure up from the bottom both share.
  const covered = Math.min(keyboard.height, windowHeight - keyboard.screenY);
  const below = container.height - view.y - view.height;
  return Math.max(covered - below, 0);
}

/** Lifts a view's content above the keyboard as `paddingBottom`. */
export function useKeyboardLift() {
  const [lift, setLift] = useState(0);
  const measured = useRef({ keyboard: null as KeyboardMetrics | null, container: null as Box | null, view: null as Box | null });

  const update = useCallback(() => {
    const { keyboard, container, view } = measured.current;
    if (!container || !view) return setLift(0);
    if (!keyboard || Platform.OS === 'ios') return setLift(keyboardLift(keyboard, Dimensions.get('window').height, container, view));
    // The height Android reports leaves out the navigation bar under the keyboard.
    const covered = { ...keyboard, height: container.height - keyboard.screenY };
    setLift(keyboardLift(covered, container.height, container, view));
  }, []);

  useEffect(() => {
    let shown = false;
    const show = (event: KeyboardEvent) => {
      shown = true;
      measured.current.keyboard = event.endCoordinates;
      update();
    };
    const hide = () => {
      shown = false;
      measured.current.keyboard = null;
      update();
    };
    // Android says only once the keyboard has moved.
    const subscriptions =
      Platform.OS === 'ios'
        ? [
            Keyboard.addListener('keyboardWillShow', show),
            Keyboard.addListener('keyboardWillChangeFrame', (event) => shown && show(event)),
            Keyboard.addListener('keyboardWillHide', hide),
          ]
        : [Keyboard.addListener('keyboardDidShow', show), Keyboard.addListener('keyboardDidHide', hide)];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [update]);

  const onContainerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      measured.current.container = event.nativeEvent.layout;
      update();
    },
    [update],
  );
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      measured.current.view = event.nativeEvent.layout;
      update();
    },
    [update],
  );

  return { lift, onContainerLayout, onLayout };
}

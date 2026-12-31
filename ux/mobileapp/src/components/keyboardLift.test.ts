import { act, renderHook } from '@testing-library/react-native';
import { DeviceEventEmitter, Dimensions, LayoutAnimation, Platform, type KeyboardMetrics, type LayoutChangeEvent } from 'react-native';

import { keyboardLift, useKeyboardLift } from './keyboardLift';

// An iPhone 14: 47 points of status bar at the top, 34 of home indicator at the bottom.
const window = { width: 390, height: 844, scale: 3, fontScale: 1 };
const fullScreen = { y: 0, height: 844 };
const belowStatusBar = { y: 47, height: 844 - 47 - 34 };
const keyboard = (height: number): KeyboardMetrics => ({ screenX: 0, screenY: window.height - height, width: 390, height });
const withSuggestions = keyboard(336);

describe('keyboardLift', () => {
  test('lifts a full screen’s content by as much of it as the keyboard covers', () => {
    expect(keyboardLift(withSuggestions, window.height, fullScreen, belowStatusBar)).toBe(336 - 34);
  });

  test('lifts a sheet’s content as far, though the sheet starts below the top of the window', () => {
    const sheet = { y: 0, height: 844 - 57 };
    expect(keyboardLift(withSuggestions, window.height, sheet, { y: 0, height: sheet.height - 34 })).toBe(336 - 34);
  });

  test.each([
    ['as it slides away', { screenX: 0, screenY: 844, width: 390, height: 336 }],
    ['under Prefer Cross-Fade Transitions, which reports no frame', { screenX: 0, screenY: 0, width: 0, height: 0 }],
  ])('leaves the content in place for the keyboard’s frame %s', (_, frame) => {
    expect(keyboardLift(frame, window.height, fullScreen, belowStatusBar)).toBe(0);
  });
});

describe('useKeyboardLift', () => {
  beforeEach(() => jest.spyOn(Dimensions, 'get').mockReturnValue(window));
  afterEach(() => jest.restoreAllMocks());

  const layout = (box: { y: number; height: number }) => ({ nativeEvent: { layout: { x: 0, width: 390, ...box } } }) as LayoutChangeEvent;
  const emit = (name: string, endCoordinates: KeyboardMetrics) =>
    act(() => {
      DeviceEventEmitter.emit(name, { duration: 250, easing: 'keyboard', endCoordinates });
    });

  async function renderIn(container: { y: number; height: number }, view: { y: number; height: number }) {
    const { result } = await renderHook(useKeyboardLift);
    await act(() => {
      result.current.onContainerLayout(layout(container));
      result.current.onLayout(layout(view));
    });
    return result;
  }
  const renderOnFullScreen = () => renderIn(fullScreen, belowStatusBar);

  test('follows the keyboard as its suggestion bar appears', async () => {
    const result = await renderOnFullScreen();
    await emit('keyboardWillShow', keyboard(291));
    expect(result.current.lift).toBe(291 - 34);

    await emit('keyboardWillChangeFrame', withSuggestions);
    expect(result.current.lift).toBe(336 - 34);
  });

  test('moves the content at once as the keyboard opens and closes, without animating it', async () => {
    const animate = jest.spyOn(LayoutAnimation, 'configureNext');
    const result = await renderOnFullScreen();

    await emit('keyboardWillShow', withSuggestions);
    expect(result.current.lift).toBe(336 - 34);
    await emit('keyboardWillHide', { screenX: 0, screenY: 844, width: 390, height: 336 });
    expect(result.current.lift).toBe(0);

    expect(animate).not.toHaveBeenCalled();
  });

  test('stays down while a hidden keyboard moves, as an iPad’s floating keyboard does', async () => {
    const result = await renderOnFullScreen();
    await emit('keyboardWillShow', withSuggestions);

    // iOS reports a keyboard that floats free as hidden.
    await emit('keyboardWillChangeFrame', { screenX: 40, screenY: 400, width: 320, height: 260 });
    await emit('keyboardWillHide', { screenX: 40, screenY: 400, width: 320, height: 260 });
    await emit('keyboardWillChangeFrame', { screenX: 40, screenY: 300, width: 320, height: 260 });

    expect(result.current.lift).toBe(0);
  });

  describe('on Android', () => {
    // A Pixel 7, whose keyboard is reported without the 24 points of navigation bar below it.
    const pixel = { y: 0, height: 914 };
    const belowBars = { y: 54, height: 914 - 54 - 24 };
    const open = { screenX: 0, screenY: 578, width: 411, height: 312 };

    beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));

    test('lifts the content to the keyboard’s top, and puts it back once the keyboard closes', async () => {
      const result = await renderIn(pixel, belowBars);

      await emit('keyboardDidShow', open);
      expect(result.current.lift).toBe(914 - 578 - 24);

      await emit('keyboardDidHide', { ...open, screenY: 914, height: 0 });
      expect(result.current.lift).toBe(0);
    });

    test('leaves the content in place where the window has been resized for the keyboard', async () => {
      const result = await renderIn({ y: 0, height: 578 }, { y: 54, height: 578 - 54 });

      await emit('keyboardDidShow', open);

      expect(result.current.lift).toBe(0);
    });
  });
});

import { act, fireEvent, renderRouter, screen, within } from './test/router';

import { DeviceEventEmitter, Dimensions, Platform, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from './auth/AuthProvider';
import { ReportDialog } from './report/Report';

type Node = ReturnType<typeof screen.getByText>;
type Phone = { os: 'ios' | 'android'; width: number; height: number; top: number; bottom: number; keyboard: number; fontScale: number };

const iPhoneSE: Phone = { os: 'ios', width: 375, height: 667, top: 20, bottom: 0, keyboard: 260, fontScale: 1 };
const iPhone17: Phone = { os: 'ios', width: 402, height: 874, top: 62, bottom: 34, keyboard: 336, fontScale: 1 };
const threeButtons: Phone = { os: 'android', width: 411, height: 914, top: 52, bottom: 48, keyboard: 336, fontScale: 1 };
const largest = 3.1;

const longText = 'The Gracchi brothers were tribunes who tried to share out public land. '.repeat(12);

afterEach(() => jest.restoreAllMocks());

/** Opens the dialog on a phone. Jest lays nothing out, so this does, as columns of text, fields and buttons. */
async function openOn(phone: Phone) {
  const { get } = Dimensions;
  const window = { width: phone.width, height: phone.height, scale: 2, fontScale: phone.fontScale };
  jest.replaceProperty(Platform, 'OS', phone.os);
  jest.spyOn(Dimensions, 'get').mockImplementation((dim) => (dim === 'window' ? window : get(dim)));
  let scrolled = 0;
  let furthest = 0;
  jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation((to) => {
    scrolled = Math.max(0, Math.min((to as { y: number }).y, furthest));
  });
  const insets = { top: phone.top, bottom: phone.bottom, left: 0, right: 0 };
  const Opened = () => (
    <AuthProvider>
      <SafeAreaProvider initialMetrics={{ insets, frame: { x: 0, y: 0, width: phone.width, height: phone.height } }}>
        <ReportDialog reported={{ kind: 'rewrite', text: longText, message: 'Make it shorter' }} onClose={() => {}} />
      </SafeAreaProvider>
    </AuthProvider>
  );
  await renderRouter({ index: Opened }, { initialUrl: '/' });
  await screen.findByRole('header', { name: 'Report this rewrite' });

  const boxes = new Map<Node, { y: number; height: number }>();
  const told = new Map<string, number>();
  const style = (node: Node) => StyleSheet.flatten(node.props.style) ?? {};
  const pad = (of: ReturnType<typeof style>, side: 'paddingTop' | 'paddingBottom') => Number(of[side] ?? of.paddingVertical ?? of.padding ?? 0);
  const nodes = (node: Node) => node.children.filter((child): child is Node => typeof child !== 'string');
  const inFlow = (node: Node) => nodes(node).filter((child) => style(child).position !== 'absolute');

  const textHeight = (node: Node, text: string, width: number) => {
    const { fontSize = 14, lineHeight = fontSize * 1.36 } = style(node);
    const scale = Math.min(phone.fontScale, node.props.maxFontSizeMultiplier ?? Infinity);
    return Math.ceil((text.length * fontSize * scale * 0.5) / width) * lineHeight * scale;
  };
  const words = (node: Node): string => node.children.map((child) => (typeof child === 'string' ? child : words(child))).join('');

  /** Gives a node and all in it their places, and returns its height. */
  const place = (node: Node, top: number, width: number): number => {
    const own = style(node);
    const inner = width - 2 * Number(own.paddingHorizontal ?? own.padding ?? 0);
    let height: number;
    if (node.type === 'Text') height = textHeight(node, words(node), inner) + pad(own, 'paddingTop') + pad(own, 'paddingBottom');
    else if (node.type === 'TextInput') {
      height = textHeight(node, String(node.props.value), inner) + pad(own, 'paddingTop') + pad(own, 'paddingBottom');
      height = Math.min(height, Number(own.maxHeight ?? Infinity));
    } else {
      const spaced = node.type === 'RCTScrollView' ? (StyleSheet.flatten(node.props.contentContainerStyle) ?? {}) : own;
      let y = pad(own, 'paddingTop');
      const column = node.type === 'RCTScrollView' ? nodes(node).flatMap(inFlow) : inFlow(node);
      column.forEach((child, at) => {
        if (at > 0) y += Number(spaced.gap ?? 0);
        y += Number(style(child).marginTop ?? 0);
        y += place(child, y, inner);
      });
      height = y + pad(own, 'paddingBottom');
    }
    height = Math.max(height, Number(own.minHeight ?? 0));
    boxes.set(node, { y: top, height });
    return height;
  };

  const body = () => {
    let node: Node | null = screen.getByLabelText('What’s wrong with it?');
    while (node && node.type !== 'RCTScrollView') node = node.parent;
    return node!;
  };
  const dialog = () => body().parent!;
  const screenView = () => dialog().parent!;
  let keyboardTop = phone.height;
  let viewport = 0;
  let dialogTop = 0;
  let dialogHeight = 0;

  const layOut = async () => {
    for (let round = 0; round < 8; round += 1) {
      boxes.clear();
      const around = style(screenView());
      const top = pad(around, 'paddingTop');
      const space = phone.height - top - pad(around, 'paddingBottom');
      const whole = place(dialog(), 0, phone.width - 2 * 24);
      const content = boxes.get(body())!.height;
      viewport = Math.max(0, content - Math.max(0, whole - space));
      furthest = content - viewport;
      scrolled = Math.min(scrolled, furthest);
      // What doesn't fit once the body has no height left runs out of the dialog.
      dialogHeight = Math.min(whole - content + viewport, space);
      dialogTop = top + (space - dialogHeight) / 2;
      // What is under the body moves up as the body shrinks.
      for (const child of inFlow(dialog())) {
        const box = boxes.get(child)!;
        if (box.y > boxes.get(body())!.y) box.y -= content - viewport;
      }
      boxes.set(body(), { ...boxes.get(body())!, height: viewport });
      boxes.set(screenView(), { y: 0, height: phone.height });

      let changed = false;
      for (const [node, { y, height }] of [...boxes]) {
        const key = `${node.type}:${node.props.accessibilityLabel ?? words(node).slice(0, 40)}:${node.parent?.type}`;
        if (!node.props.onLayout || told.get(key) === y * 10_000 + height) continue;
        told.set(key, y * 10_000 + height);
        changed = true;
        await fireEvent(node, 'layout', { persist() {}, nativeEvent: { layout: { x: 0, y, width: phone.width, height } } });
      }
      if (body().props.onContentSizeChange) await fireEvent(body(), 'contentSizeChange', phone.width, content);
      if (!changed) return;
    }
    throw new Error('The dialog never settles');
  };

  const inSight = () => {
    const top = dialogTop + boxes.get(body())!.y;
    return { top, bottom: top + viewport };
  };

  /** Where something in the dialog is on the screen, and whether all of it shows. */
  const where = (node: Node) => {
    let top = 0;
    let inBody = false;
    for (let at: Node | null = node; at && at !== dialog(); at = at.parent) {
      if (at === body()) inBody = true;
      top += boxes.get(at)?.y ?? 0;
    }
    top += dialogTop - (inBody ? scrolled : 0);
    const bottom = top + boxes.get(node)!.height;
    const shown = inBody ? inSight() : { top: dialogTop, bottom: Math.min(dialogTop + dialogHeight, keyboardTop) };
    return { top, bottom, inBody, whole: top >= shown.top - 0.5 && bottom <= shown.bottom + 0.5 };
  };

  const field = () => screen.getByLabelText('What’s wrong with it?');
  const button = (name: string) => screen.getByRole('button', { name });
  await layOut();
  return {
    layOut,
    field: () => where(field()),
    button: (name: string) => where(button(name)),
    failure: () => where(within(dialog()).getByText(/couldn’t be sent/)),
    keyboardTop: () => keyboardTop,
    dialog: () => ({ top: dialogTop, bottom: dialogTop + dialogHeight }),
    inSight,
    /** Whether all of something shows, once the person has scrolled to it if they can. */
    reaches(node: Node) {
      const { top, inBody } = where(node);
      if (inBody && body().props.scrollEnabled !== false)
        scrolled = Math.max(0, Math.min(scrolled + top - inSight().top, furthest));
      return where(node).whole;
    },
    async openKeyboard() {
      await fireEvent(field(), 'focus');
      await act(async () => {
        keyboardTop = phone.height - phone.keyboard;
        const endCoordinates = { screenX: 0, screenY: keyboardTop, width: phone.width, height: phone.keyboard };
        for (const name of phone.os === 'ios' ? ['keyboardWillShow', 'keyboardDidShow'] : ['keyboardDidShow'])
          DeviceEventEmitter.emit(name, { duration: 0, easing: 'keyboard', endCoordinates });
      });
      await layOut();
    },
    async closeKeyboard() {
      await fireEvent(field(), 'blur');
      await act(async () => {
        keyboardTop = phone.height;
        const endCoordinates = { screenX: 0, screenY: phone.height, width: phone.width, height: 0 };
        for (const name of phone.os === 'ios' ? ['keyboardWillHide', 'keyboardDidHide'] : ['keyboardDidHide'])
          DeviceEventEmitter.emit(name, { duration: 0, easing: 'keyboard', endCoordinates });
      });
      await layOut();
    },
    async type(text: string) {
      await fireEvent.changeText(field(), text);
      await layOut();
    },
    async scrollToEnd() {
      scrolled = furthest;
      await fireEvent.scroll(body(), { nativeEvent: { contentOffset: { x: 0, y: scrolled } } });
    },
    /** Sends the report, which fails as nobody is signed in. */
    async sendAndFail() {
      await fireEvent.press(button('Send report'));
      await screen.findByText(/couldn’t be sent/);
      await layOut();
    },
  };
}

describe.each([
  ['an iPhone SE', iPhoneSE],
  ['an iPhone SE at the largest text', { ...iPhoneSE, fontScale: largest }],
  ['an iPhone 17', iPhone17],
  ['an iPhone 17 at the largest text', { ...iPhone17, fontScale: largest }],
  ['Android with three buttons', threeButtons],
])('on %s', (_, phone) => {
  test('the field stays in sight above the keyboard as more is typed in it', async () => {
    const report = await openOn(phone);
    await report.openKeyboard();
    expect(report.field().whole).toBe(true);

    for (const typed of ['It is wrong.', longText.slice(0, 120), longText.slice(0, 600)]) {
      await report.type(typed);
      expect(report.field().whole).toBe(true);
      expect(report.field().bottom).toBeLessThanOrEqual(report.keyboardTop());
    }
  });

  test('typing brings the field back after the report is scrolled', async () => {
    const report = await openOn(phone);
    await report.openKeyboard();
    await report.type('It is wr');
    await report.scrollToEnd();
    expect(report.field().whole).toBe(false);

    await report.type('It is wro');

    expect(report.field().whole).toBe(true);
  });

  test('what the report holds and its buttons can be reached with the keyboard open, and the dialog sits on the keyboard', async () => {
    const report = await openOn(phone);
    await report.openKeyboard();

    for (const node of [screen.getByRole('button', { name: 'Send report' }), screen.getByRole('button', { name: 'Cancel' }), screen.getByText('The rewrite')])
      expect(report.reaches(node)).toBe(true);
    expect(report.dialog().bottom).toBeCloseTo(report.keyboardTop());
  });

  test('the dialog keeps as much room below it as above, clear of the system’s own, with its buttons whole', async () => {
    const report = await openOn(phone);
    const check = () => {
      const { top, bottom } = report.dialog();
      expect(top).toBeCloseTo(phone.height - bottom);
      expect(top).toBeGreaterThanOrEqual(Math.max(48, phone.top));
      expect(bottom).toBeLessThan(phone.height - phone.bottom);
      for (const name of ['Send report', 'Cancel']) {
        expect(report.button(name).whole).toBe(true);
        expect(report.button(name).bottom).toBeLessThan(bottom);
      }
    };
    check();

    await report.sendAndFail();
    check();

    await report.openKeyboard();
    await report.closeKeyboard();
    check();
  });

  test('a report that couldn’t be sent says so in sight, wherever the report was scrolled to', async () => {
    const report = await openOn(phone);
    await report.scrollToEnd();

    await report.sendAndFail();

    const { top, bottom, whole } = report.failure();
    const shown = report.inSight();
    // One taller than the body shows from its start.
    const fills = bottom - top > shown.bottom - shown.top && top >= shown.top && top < shown.bottom - (shown.bottom - shown.top) / 2;
    expect(whole || fills).toBe(true);
  });
});

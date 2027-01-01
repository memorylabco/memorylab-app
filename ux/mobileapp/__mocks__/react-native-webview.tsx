import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { JSDOM, VirtualConsole } from 'jsdom';

import { hideKeyboard, keyboard, showKeyboard } from '../src/test/fakes';

type Props = {
  source?: { html?: string };
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  injectedJavaScript?: string;
  injectedJavaScriptBeforeContentLoaded?: string;
  onMessage?: (event: { nativeEvent: { data: string } }) => void;
  onLoadStart?: (event: { nativeEvent: object }) => void;
  onLoad?: (event: { nativeEvent: object }) => void;
  onLoadEnd?: (event: { nativeEvent: object }) => void;
};

type PageWindow = JSDOM['window'] & {
  eval(script: string): unknown;
  ReactNativeWebView?: { postMessage(data: string): void };
};

/** How tall each block of a page's editor is, for a test of how tall the page gets. jsdom lays nothing out. */
export const layout = { blockHeight: 0 };

function layOut(window: PageWindow) {
  const { MutationObserver, HTMLElement } = window;
  const unlaid = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function () {
    return this.matches('.ProseMirror') ? new window.DOMRect(0, 0, 350, this.children.length * layout.blockHeight) : unlaid.call(this);
  };
  Object.assign(window, {
    ResizeObserver: class {
      changes: MutationObserver;
      constructor(resized: () => void) {
        this.changes = new MutationObserver(() => resized());
      }
      observe(element: Element) {
        this.changes.observe(element, { childList: true });
      }
      disconnect() {
        this.changes.disconnect();
      }
    },
  });
}

/** The page each WebView has open, so a test can act on it as the user would. */
export const openPages = new Set<PageWindow>();

/**
 * Jest has no WebView, so this one runs the page it is given in jsdom and
 * passes messages both ways as react-native-webview does.
 */
export const WebView = forwardRef<object, Props>(function WebView(props, ref) {
  const latest = useRef(props);
  latest.current = props;
  const page = useRef<PageWindow | null>(null);

  useImperativeHandle(ref, () => ({
    postMessage: (data: string) => {
      const window = page.current;
      window?.dispatchEvent(new window.MessageEvent('message', { data }));
    },
    injectJavaScript: (script: string) => page.current?.eval(script),
    requestFocus: () => {},
    reload: () => {},
    stopLoading: () => {},
  }));

  const html = props.source?.html;
  useEffect(() => {
    if (html === undefined) return;
    const event = { nativeEvent: {} };
    latest.current.onLoadStart?.(event);
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (error) => {
      throw error;
    });
    const dom = new JSDOM(html, {
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      virtualConsole,
      beforeParse(window) {
        const pageWindow = window as PageWindow;
        // jsdom lays nothing out, and has no box for a range around the caret.
        Object.assign(pageWindow.Range.prototype, {
          getClientRects: () => [],
          getBoundingClientRect: () => new pageWindow.DOMRect(0, 0, 0, 0),
        });
        if (layout.blockHeight > 0) layOut(pageWindow);
        pageWindow.ReactNativeWebView = {
          postMessage: (data) => latest.current.onMessage?.({ nativeEvent: { data } }),
        };
        const before = latest.current.injectedJavaScriptBeforeContentLoaded;
        if (before) pageWindow.eval(before);
      },
    });
    const window = dom.window as PageWindow;
    page.current = window;
    // The phone's keyboard is up while an editable element of the page has the focus.
    const editable = (target: EventTarget | null) =>
      target instanceof window.Element && target.closest('[contenteditable="true"]') !== null;
    window.addEventListener('focusin', (event) => {
      if (editable(event.target)) showKeyboard('page');
    });
    window.addEventListener('focusout', (event) => {
      if (!editable((event as FocusEvent).relatedTarget) && keyboard.for === 'page') hideKeyboard();
    });
    openPages.add(window);
    const injected = latest.current.injectedJavaScript;
    if (injected) window.eval(injected);
    latest.current.onLoad?.(event);
    latest.current.onLoadEnd?.(event);
    return () => {
      openPages.delete(window);
      page.current = null;
      window.close();
    };
  }, [html]);

  return (
    <View testID="webview-container" style={props.containerStyle}>
      <View testID="webview" style={props.style} />
    </View>
  );
});

export default WebView;

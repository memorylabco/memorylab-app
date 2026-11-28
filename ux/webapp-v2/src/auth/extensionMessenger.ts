import type { ExtensionMessage } from './services';

// Posts to the extension's auth-bridge.js, with the same message and target origin as v1's /auth. Chrome injects the
// bridge at document_idle, after this runs, and the bridge announces itself; messages wait for that, so each is
// posted once, to a listener. Without the extension nothing is posted.
export function extensionMessenger(page: Window, signal?: AbortSignal): (message: ExtensionMessage) => void {
  let bridgeReady = false;
  const waiting: ExtensionMessage[] = [];
  const post = (message: ExtensionMessage) => page.postMessage(message, page.location.origin);

  page.addEventListener(
    'extensionBridgeReady',
    () => {
      bridgeReady = true;
      waiting.splice(0).forEach(post);
    },
    { once: true, signal },
  );

  return (message) => {
    if (bridgeReady) post(message);
    else waiting.push(message);
  };
}

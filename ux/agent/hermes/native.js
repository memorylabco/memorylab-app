// Stands in for what the phone gives JavaScript natively, before React Native's own setup runs.
(function (host) {
  // Answers any call with the same value, for the native parts Study AI doesn't use.
  const answering = (value) => new Proxy({}, { get: () => () => value });
  const constants = (values) => ({ getConstants: () => values });
  const screen = { width: 393, height: 852, scale: 3, fontScale: 1 };

  host.RN$Bridgeless = true;
  host.RN$useAlwaysAvailableJSErrorHandling = true;
  host.RN$registerCallableModule = () => {};
  host.RN$handleException = (error) => {
    host.print(`${error.message}\n${error.stack}`);
    return true;
  };
  host.nativeLoggingHook = (message) => host.print(message);
  host.nativeFabricUIManager = answering(undefined);
  host.requestAnimationFrame = (callback) => host.setTimeout(() => callback(Date.now()), 16);
  host.cancelAnimationFrame = host.clearTimeout;
  Error.prototype.jsEngine = 'hermes';
  host.nativeModuleProxy = {
    BlobModule: answering({}),
    DeviceInfo: constants({ Dimensions: { window: screen, screen } }),
    ExponentConstants: constants({}),
    FileReaderModule: answering({}),
    ImageLoader: answering({}),
    NativeDOMCxx: answering(undefined),
    NativeIdleCallbacksCxx: {
      requestIdleCallback: (callback) => host.setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 0 }), 1),
      cancelIdleCallback: host.clearTimeout,
    },
    NativeMicrotasksCxx: { queueMicrotask: host.queueMicrotask },
    NativePerformanceCxx: { now: () => Date.now(), getSupportedPerformanceEntryTypes: () => [] },
    NativeReactNativeFeatureFlagsCxx: answering(false),
    Networking: answering({}),
    PlatformConstants: constants({
      interfaceIdiom: 'phone',
      isTesting: false,
      osVersion: '18.0',
      reactNativeVersion: { major: 0, minor: 88, patch: 1 },
      systemName: 'iOS',
    }),
    SourceCode: constants({ scriptURL: null }),
    WebSocketModule: answering({}),
  };
})(globalThis);

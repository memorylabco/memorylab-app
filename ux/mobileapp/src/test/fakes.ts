import { contentServer as serverFor, type ContentServer } from '@memorylab/storage/test/contentServer';
import { DeviceEventEmitter, Dimensions, Platform } from 'react-native';

// Jest runs on Node; the app's type-check doesn't include Node's types.
const { createHash, getRandomValues, randomUUID } = require('node:crypto') as {
  createHash(algorithm: string): { update(data: string): { digest(encoding: 'hex'): string } };
  getRandomValues<T extends ArrayBufferView>(array: T): T;
  randomUUID(): string;
};

export const env = {
  contentApiUrl: 'https://api.test/api',
  firebaseApiKey: 'test-firebase-key',
  googleWebClientId: 'test-web-client-id.apps.googleusercontent.com',
  googleIosClientId: 'test-ios-client-id.apps.googleusercontent.com',
  emailLinkUrl: 'https://links.test/sign-in',
};

// The account a store's reviewer signs in to, whose address the build knows only by its hash.
export const reviewer = { email: 'reviewer@example.com', password: 'correct horse battery' };

export const user = { id: 'uid-1', email: 'ada@example.com', name: 'Ada', picture: '', aiCredit: 10 };

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

// --- expo-secure-store -------------------------------------------------------

export const secureStore = new Map<string, string>();

// A test can hold every read until it resolves this promise, or make reads fail.
export const secureStoreReads = {
  held: undefined as Promise<void> | undefined,
  // Or hold the answers to reads of one key, which hold the value stored when they were asked.
  heldKey: undefined as { key: string; until: Promise<void> } | undefined,
  fail: false,
  failKey: undefined as string | undefined,
};

// A test can hold every write and delete until it resolves this promise, or make them fail.
export const secureStoreWrites = { held: undefined as Promise<void> | undefined, failSets: false, failDeletes: false };

// iOS's keychain accessibility, as expo-secure-store names it.
const accessibility = {
  AFTER_FIRST_UNLOCK: 0,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  ALWAYS: 2,
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 3,
  ALWAYS_THIS_DEVICE_ONLY: 4,
  WHEN_UNLOCKED: 5,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
};
const thisDeviceOnly = new Set([1, 3, 4, 6]);
// Each key's accessibility as last written, WHEN_UNLOCKED unless the write said otherwise.
const secureStoreAccessible = new Map<string, number>();

/** Restores the phone's encrypted backup to a new iPhone, which keeps only the items not kept to the phone that wrote them. */
export function restoreBackupToNewPhone() {
  for (const key of [...secureStore.keys()]) if (thisDeviceOnly.has(secureStoreAccessible.get(key)!)) secureStore.delete(key);
}

export const fakeSecureStore = {
  ...accessibility,
  getItemAsync: async (key: string) => {
    await secureStoreReads.held;
    if (secureStoreReads.heldKey?.key === key) {
      const { until } = secureStoreReads.heldKey;
      const value = secureStore.get(key) ?? null;
      await until;
      return value;
    }
    if (secureStoreReads.fail || secureStoreReads.failKey === key) throw new Error('User interaction is not allowed.');
    return secureStore.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string, options?: { keychainAccessible?: number }) => {
    await secureStoreWrites.held;
    if (secureStoreWrites.failSets) throw new Error('The Keychain could not save the item.');
    secureStore.set(key, value);
    secureStoreAccessible.set(key, options?.keychainAccessible ?? accessibility.WHEN_UNLOCKED);
  },
  deleteItemAsync: async (key: string) => {
    await secureStoreWrites.held;
    if (secureStoreWrites.failDeletes) throw new Error('The Keychain could not delete the item.');
    secureStore.delete(key);
  },
};

export const secureStoreHolds = (text: string) => [...secureStore.values()].some((value) => value.includes(text));

// --- expo-updates --------------------------------------------------------------

// The update the server has for this app, if any, which it can withdraw once found, and what the phone did about it.
const noUpdates = { enabled: true, offline: false, available: false, withdrawn: false, downloaded: false, restarted: false, reloadFails: false };
export const updates = { ...noUpdates };

export const fakeUpdates = {
  get isEnabled() {
    return updates.enabled;
  },
  checkForUpdateAsync: async () => {
    if (!updates.enabled || updates.offline) throw new Error('Failed to check for update');
    return { isAvailable: updates.available, isRollBackToEmbedded: false };
  },
  fetchUpdateAsync: async () => {
    if (updates.offline) throw new Error('Failed to download the update');
    updates.downloaded = updates.available && !updates.withdrawn;
    return { isNew: updates.downloaded, isRollBackToEmbedded: false };
  },
  reloadAsync: async () => {
    if (updates.reloadFails) throw new Error('Could not reload application');
    updates.restarted = updates.downloaded;
  },
};

// --- expo-clipboard ----------------------------------------------------------

export const clipboard = { text: '', fails: false };

export const fakeClipboard = {
  setStringAsync: async (text: string) => {
    if (clipboard.fails) throw new Error('The clipboard is not available');
    clipboard.text = text;
    return true;
  },
};

// --- expo-crypto -------------------------------------------------------------

// A test can hold every digest until it resolves this promise.
export const digests = { held: undefined as Promise<void> | undefined };

export const fakeCrypto = {
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  CryptoEncoding: { HEX: 'hex' },
  getRandomValues,
  randomUUID,
  digestStringAsync: async (algorithm: string, data: string) => {
    if (algorithm !== 'SHA-256') throw new Error(`unexpected digest ${algorithm}`);
    await digests.held;
    return sha256(data);
  },
};

// --- Native Google and Apple sign-in ----------------------------------------

// What Google Sign-In rejects with on Android: Google Play services' status code, as a string.
export const googleErrors = {
  developer: {
    code: '10',
    message: 'DEVELOPER_ERROR: Follow troubleshooting instructions at https://react-native-google-signin.github.io/docs/troubleshooting',
  },
  network: { code: '7', message: 'NETWORK_ERROR' },
};

export const google = {
  cancels: false,
  fails: undefined as { code: string; message: string } | undefined,
  // Firebase accepts only google-id-token.
  idToken: 'google-id-token',
  options: undefined as Record<string, unknown> | undefined,
};

export const fakeGoogleSignin = {
  GoogleSignin: {
    configure: (options: Record<string, unknown>) => {
      google.options = options;
    },
    hasPlayServices: async () => true,
    signIn: async () => {
      if (google.cancels) return { type: 'cancelled', data: null };
      if (google.fails) throw Object.assign(new Error(google.fails.message), { code: google.fails.code });
      // Google returns no ID token unless the web client id is configured.
      const idToken = google.options?.webClientId === env.googleWebClientId ? google.idToken : null;
      return { type: 'success', data: { idToken, user: { email: user.email }, scopes: [], serverAuthCode: null } };
    },
  },
};

export const apple = { available: true, cancels: false, hashedNonce: undefined as string | undefined };

export const fakeAppleAuthentication = {
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
  isAvailableAsync: async () => apple.available,
  signInAsync: async (options: { nonce?: string }) => {
    if (apple.cancels) throw Object.assign(new Error('The user canceled'), { code: 'ERR_REQUEST_CANCELED' });
    apple.hashedNonce = options.nonce;
    return {
      user: 'apple-user',
      identityToken: 'apple-identity-token',
      authorizationCode: 'apple-authorization-code',
      email: user.email,
      fullName: null,
      realUserStatus: 1,
      state: null,
    };
  },
};

// --- expo-speech-recognition --------------------------------------------------

type SpeechEvents = {
  start: () => void;
  end: () => void;
  result: (event: { isFinal: boolean; results: { transcript: string; confidence: number; segments: [] }[] }) => void;
  error: (event: { error: string; message: string }) => void;
};

const speechListeners = new Map<keyof SpeechEvents, Set<(event?: any) => void>>();

const emitSpeech = <K extends keyof SpeechEvents>(name: K, event?: Parameters<SpeechEvents[K]>[0]) => {
  for (const listener of speechListeners.get(name) ?? []) listener(event);
};

// The recognizer of a phone that hears only what the test says.
export const speech = {
  permission: 'granted' as 'granted' | 'denied',
  permissionRequests: 0,
  // A test can hold the permission prompt open until it resolves this promise.
  permissionHeld: undefined as Promise<void> | undefined,
  onDevice: true,
  // What getSupportedLocales reports: every language the on-device recognizer knows, and those already downloaded.
  locales: ['en-GB', 'en-US', 'fr-FR'],
  installed: ['en-US', 'fr-FR'],
  // The languages an iPhone lists but recognises only on Apple's servers.
  serverOnly: [] as string[],
  // A test can hold the app's own on-device check, on iOS, until it resolves this promise.
  onDeviceCheckHeld: undefined as Promise<void> | undefined,
  localesFail: false,
  // A test can hold the language list open until it resolves this promise.
  localesHeld: undefined as Promise<void> | undefined,
  download: 'download_success' as 'download_success' | 'download_scheduled' | 'opened_dialog' | 'fails',
  downloadsRequested: [] as string[],
  listening: false,
  startedWith: [] as Record<string, unknown>[],
  // What iOS's own final result, sent once stopped, holds: the last phrase only, or every phrase heard since starting.
  iosStopRepeats: 'phrase' as 'phrase' | 'session',
  // A last phrase Android 13 and later can still send while stopping, with no interim result first.
  androidStopPhrase: undefined as string | undefined,
  // A test can hold the end of a recognition stopped until it resolves this promise, as iOS stops on its own time.
  endHeld: undefined as Promise<void> | undefined,
  // The phrases heard since starting, the last of which may still be spoken.
  phrases: [] as { transcript: string; settled: boolean }[],
  /** Hears a phrase, still being spoken unless `isFinal`; iOS 18 and later settle a phrase at each pause. */
  say(transcript: string, isFinal = true) {
    if (!speech.listening) throw new Error('The recognizer is not listening');
    emitResult(transcript, isFinal);
    const last = speech.phrases.at(-1);
    if (last && !last.settled) last.transcript = transcript;
    else speech.phrases.push({ transcript, settled: false });
    speech.phrases.at(-1)!.settled = isFinal;
  },
};

// After its first final result, the library starts each iOS transcript with a space.
const emitResult = (transcript: string, isFinal: boolean) => {
  const spaced = ios() && speech.phrases.some((phrase) => phrase.settled) ? ` ${transcript}` : transcript;
  emitSpeech('result', { isFinal, results: [{ transcript: spaced, confidence: 0.9, segments: [] }] });
};

const endSpeech = () => {
  if (!speech.listening) return;
  speech.listening = false;
  speech.phrases = [];
  emitSpeech('end');
};

// iOS sends its own final result once stopped, though a pause has settled what it holds already.
const stopSpeech = () => {
  if (speech.listening && ios() && speech.phrases.length > 0) {
    const repeated = speech.iosStopRepeats === 'phrase' ? speech.phrases.slice(-1) : speech.phrases;
    emitResult(repeated.map((phrase) => phrase.transcript).join(' '), true);
  }
  if (speech.listening && !ios() && speech.androidStopPhrase !== undefined) emitResult(speech.androidStopPhrase, true);
  if (speech.endHeld) void speech.endHeld.then(endSpeech);
  else endSpeech();
};

const ios = () => Platform.OS === 'ios';

// The library reports every language iOS lists as installed.
const installedLocales = () => (ios() ? speech.locales : speech.installed);

const iosRecognisesOnDevice = (locale: string) =>
  speech.onDevice && speech.locales.includes(locale) && !speech.serverOnly.includes(locale);

// The phone's own language, which the library's on-device check asks about on iOS.
const phoneLanguage = 'en-US';

export const fakeSpeechRecognition = {
  ExpoSpeechRecognitionModule: {
    supportsOnDeviceRecognition: () => (ios() ? iosRecognisesOnDevice(phoneLanguage) : speech.onDevice),
    isRecognitionAvailable: () => true,
    requestPermissionsAsync: async () => {
      speech.permissionRequests += 1;
      await speech.permissionHeld;
      const granted = speech.permission === 'granted';
      return { granted, status: speech.permission, canAskAgain: !granted, expires: 'never' };
    },
    getPermissionsAsync: async () => {
      const granted = speech.permission === 'granted';
      return { granted, status: speech.permission, canAskAgain: !granted, expires: 'never' };
    },
    start(options: Record<string, unknown>) {
      speech.startedWith.push(options);
      if (speech.permission !== 'granted') {
        emitSpeech('error', { error: 'not-allowed', message: 'Missing microphone permission' });
        emitSpeech('end');
        return;
      }
      if (options.requiresOnDeviceRecognition === true && !installedLocales().includes(options.lang as string)) {
        emitSpeech('error', { error: 'language-not-supported', message: 'Requested language is supported, but not yet downloaded.' });
        emitSpeech('end');
        return;
      }
      // With no network, only on-device recognition can hear anything.
      if (options.requiresOnDeviceRecognition !== true && network.offline) {
        emitSpeech('error', { error: 'network', message: 'Network request failed' });
        emitSpeech('end');
        return;
      }
      speech.listening = true;
      speech.phrases = [];
      emitSpeech('start');
    },
    stop: stopSpeech,
    abort: endSpeech,
    addListener<K extends keyof SpeechEvents>(name: K, listener: SpeechEvents[K]) {
      const listeners = speechListeners.get(name) ?? new Set();
      speechListeners.set(name, listeners);
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
    getSupportedLocales: async () => {
      await speech.localesHeld;
      if (speech.localesFail) throw new Error('error_5');
      return { locales: [...speech.locales], installedLocales: [...installedLocales()] };
    },
    androidTriggerOfflineModelDownload: async ({ locale }: { locale: string }) => {
      speech.downloadsRequested.push(locale);
      if (speech.download === 'fails') throw new Error('Failed to download model.');
      if (speech.download === 'download_success') speech.installed.push(locale);
      return { status: speech.download, message: '' };
    },
  },
  useSpeechRecognitionEvent<K extends keyof SpeechEvents>(name: K, listener: SpeechEvents[K]) {
    const { useEffect, useRef } = require('react') as typeof import('react');
    const latest = useRef(listener);
    latest.current = listener;
    useEffect(() => {
      const forward = (event?: any) => (latest.current as (event?: any) => void)(event);
      const listeners = speechListeners.get(name) ?? new Set();
      speechListeners.set(name, listeners);
      listeners.add(forward);
      return () => {
        listeners.delete(forward);
      };
    }, [name]);
  },
};

// --- The app's on-device-speech module ------------------------------------------

export const fakeOnDeviceSpeech = {
  OnDeviceSpeech: {
    supportsOnDeviceRecognition: async (locale: string) => {
      await speech.onDeviceCheckHeld;
      return iosRecognisesOnDevice(locale);
    },
  },
};

// --- expo-notifications ----------------------------------------------------------

type PermissionState = 'undetermined' | 'granted' | 'denied';

type ScheduledNotification = {
  identifier: string;
  content: { title?: string | null; body?: string | null; data?: Record<string, unknown>; sound?: unknown };
  trigger: { type: 'date'; date: Date | number; channelId?: string };
};

type NotificationResponse = {
  actionIdentifier: string;
  notification: { date: number; request: ScheduledNotification };
};

const notificationTapListeners = new Set<(response: NotificationResponse) => void>();

const defaultAction = 'expo.modules.notifications.actions.DEFAULT';

// The notifications of a phone whose user answers the permission prompt as the test says.
export const notifications = {
  permission: 'undetermined' as PermissionState,
  answer: 'granted' as 'granted' | 'denied',
  prompts: 0,
  channels: new Map<string, { name: string }>(),
  scheduled: [] as ScheduledNotification[],
  scheduleFails: false,
  cancelFails: false,
  // The tap the app last heard of, such as the one that launched it.
  lastResponse: null as NotificationResponse | null,
  /** Taps a scheduled notification as though the phone had shown it, while the app runs in the background. */
  tap(notification: ScheduledNotification) {
    const response = { actionIdentifier: defaultAction, notification: { date: Date.now(), request: structuredClone(notification) } };
    notifications.lastResponse = response;
    for (const listener of notificationTapListeners) listener(response);
  },
  /** Leaves a tap on a scheduled notification for the app to find when it launches. */
  launchFrom(notification: ScheduledNotification) {
    notifications.lastResponse = { actionIdentifier: defaultAction, notification: { date: Date.now(), request: structuredClone(notification) } };
  },
};

const iosStatus = { undetermined: 0, denied: 1, granted: 2 } as const;

const permissionResponse = () => {
  const { permission } = notifications;
  return {
    status: permission,
    granted: permission === 'granted',
    canAskAgain: permission === 'undetermined',
    expires: 'never',
    ...(Platform.OS === 'ios' ? { ios: { status: iosStatus[permission] } } : {}),
  };
};

export const fakeNotifications = {
  DEFAULT_ACTION_IDENTIFIER: defaultAction,
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily', TIME_INTERVAL: 'timeInterval' },
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  IosAuthorizationStatus: { NOT_DETERMINED: 0, DENIED: 1, AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 },
  getPermissionsAsync: async () => permissionResponse(),
  requestPermissionsAsync: async () => {
    // Android 13 shows no prompt until the app has a notification channel.
    const prompts = Platform.OS !== 'android' || notifications.channels.size > 0;
    if (notifications.permission === 'undetermined' && prompts) {
      notifications.prompts += 1;
      notifications.permission = notifications.answer;
    }
    return permissionResponse();
  },
  setNotificationChannelAsync: async (id: string, channel: { name: string }) => {
    if (Platform.OS !== 'android') return null;
    notifications.channels.set(id, { name: channel.name });
    return { id, ...channel };
  },
  scheduleNotificationAsync: async ({ identifier, content, trigger }: Partial<ScheduledNotification>) => {
    if (trigger?.type !== 'date') throw new Error(`unexpected trigger ${JSON.stringify(trigger)}`);
    // iOS refuses a date that has passed.
    if (new Date(trigger.date).getTime() <= Date.now()) throw new Error('The trigger date has passed');
    if (notifications.scheduleFails) throw new Error('Failed to schedule the notification');
    const id = identifier ?? randomUUID();
    notifications.scheduled = notifications.scheduled.filter((n) => n.identifier !== id);
    notifications.scheduled.push({ identifier: id, content: structuredClone(content ?? {}), trigger: { ...trigger } });
    return id;
  },
  getAllScheduledNotificationsAsync: async () => structuredClone(notifications.scheduled),
  cancelScheduledNotificationAsync: async (identifier: string) => {
    notifications.scheduled = notifications.scheduled.filter((n) => n.identifier !== identifier);
  },
  cancelAllScheduledNotificationsAsync: async () => {
    if (notifications.cancelFails) throw new Error('Failed to cancel the notifications');
    notifications.scheduled = [];
  },
  addNotificationResponseReceivedListener(listener: (response: NotificationResponse) => void) {
    notificationTapListeners.add(listener);
    return { remove: () => notificationTapListeners.delete(listener) };
  },
  getLastNotificationResponse: () => notifications.lastResponse,
  clearLastNotificationResponse: () => {
    notifications.lastResponse = null;
  },
};

// --- @react-native-community/datetimepicker ----------------------------------------

type TimePickerProps = {
  value: Date;
  mode?: string;
  display?: string;
  onValueChange?: (event: { nativeEvent: { timestamp: number; utcOffset: number } }, date: Date) => void;
  onDismiss?: () => void;
};

// The phone's time picker: a wheel on iOS, a dialog on Android.
export const timePicker = {
  shown: undefined as TimePickerProps | undefined,
  /** Sets the picker to a time, as the user would. */
  pick(hour: number, minute: number) {
    const shown = timePicker.shown;
    if (!shown) throw new Error('No time picker is open');
    if (shown.mode !== 'time') throw new Error(`The picker is picking a ${shown.mode ?? 'date'}`);
    const date = new Date(shown.value);
    date.setHours(hour, minute, 0, 0);
    shown.onValueChange?.({ nativeEvent: { timestamp: date.getTime(), utcOffset: -date.getTimezoneOffset() } }, date);
  },
  /** Closes Android's dialog with Cancel. */
  dismiss() {
    timePicker.shown?.onDismiss?.();
  },
};

function FakeDateTimePicker(props: TimePickerProps) {
  const { useEffect } = require('react') as typeof import('react');
  useEffect(() => {
    timePicker.shown = props;
    return () => {
      if (timePicker.shown === props) timePicker.shown = undefined;
    };
  });
  return null;
}

export const fakeDateTimePicker = { __esModule: true, default: FakeDateTimePicker };

// --- The phone's light or dark appearance ------------------------------------------

type Scheme = 'light' | 'dark';

// As on iOS: the phone's setting, and the app's override of it, which its windows and native views draw in.
export const appearance = {
  phone: 'light' as Scheme,
  override: null as Scheme | null,
  // The scheme React Native last told the app about.
  reported: 'light' as Scheme,
};

const appScheme = () => appearance.override ?? appearance.phone;

function reportAppearance() {
  if (appScheme() === appearance.reported) return;
  appearance.reported = appScheme();
  DeviceEventEmitter.emit('appearanceChanged', { colorScheme: appearance.reported });
}

/** Turns the phone light or dark, as the user would in Settings, while the app runs. */
export function setPhoneAppearance(scheme: Scheme) {
  appearance.phone = scheme;
  reportAppearance();
}

/** The scheme the phone draws the app's native views in, such as the keyboard, the time picker and alerts. */
export const nativeAppearance = () => appScheme();

/** A new launch's windows start with no override. */
export function relaunchAppearance() {
  appearance.override = null;
  reportAppearance();
}

export const fakeAppearance = {
  __esModule: true,
  default: {
    getColorScheme: () => appearance.reported,
    setColorScheme(style: Scheme | 'auto' | 'unspecified') {
      appearance.override = style === 'light' || style === 'dark' ? style : null;
      reportAppearance();
    },
    addListener() {},
    removeListeners() {},
  },
};

// --- The status bar ----------------------------------------------------------------

// React Native sends the style only when it changes, so it carries over between a file's tests as its own record does.
export const statusBar = { style: undefined as string | undefined };

export const fakeStatusBarManager = {
  __esModule: true,
  default: {
    getConstants: () => ({ HEIGHT: 42 }),
    getHeight: (callback: (result: { height: number }) => void) => callback({ height: 42 }),
    addListener() {},
    removeListeners() {},
    setStyle(style?: string | null) {
      statusBar.style = style ?? undefined;
    },
    setHidden() {},
  },
};

// --- The phone's keyboard --------------------------------------------------------

type KeyboardOwner = 'field' | 'page';

// React Native reports the system keyboard with the same events whichever view it types into.
export const keyboard = {
  // One of React Native's text fields or a web page's editable element, or null while the keyboard is down.
  for: null as KeyboardOwner | null,
};

const emitKeyboard = (names: string[], height: number) => {
  const endCoordinates = { screenX: 0, screenY: 844 - height, width: 390, height };
  for (const name of names) DeviceEventEmitter.emit(name, { duration: ios() ? 250 : 0, easing: 'keyboard', endCoordinates });
};

export function showKeyboard(owner: KeyboardOwner) {
  const wasUp = keyboard.for !== null;
  keyboard.for = owner;
  if (!wasUp) emitKeyboard(ios() ? ['keyboardWillShow', 'keyboardDidShow'] : ['keyboardDidShow'], 336);
}

export function hideKeyboard() {
  if (keyboard.for === null) return;
  keyboard.for = null;
  emitKeyboard(ios() ? ['keyboardWillHide', 'keyboardDidHide'] : ['keyboardDidHide'], 0);
}

// Keyboard.dismiss blurs React Native's focused text field, and leaves a web page's keyboard up.
const dismissKeyboard = () => {
  if (keyboard.for === 'field') hideKeyboard();
};

export const fakeDismissKeyboard = { __esModule: true, default: dismissKeyboard };

/**
 * Drags a scroll view's content, as the user would. iOS puts the keyboard away itself, whichever view
 * has it; on Android, React Native's ScrollView calls Keyboard.dismiss.
 */
export function dragContent(scrollView: { props: { keyboardDismissMode?: string; onScrollBeginDrag?: (event: object) => void } }) {
  const mode = scrollView.props.keyboardDismissMode;
  if (ios() && (mode === 'on-drag' || mode === 'interactive')) hideKeyboard();
  if (!ios() && mode === 'on-drag') dismissKeyboard();
  scrollView.props.onScrollBeginDrag?.({ nativeEvent: {} });
}

// --- fetch: the content API and Firebase Auth's REST API ---------------------

type Request = { method: string; url: URL; headers: Record<string, string>; body: any; signal?: AbortSignal };
type Reply = { status: number; body?: unknown; stream?: ReadableStream<Uint8Array> };

type ToolCall = { id: string; name: string; arguments: string };

/** What the model behind a streamed completion is sent: its preset, the names of the tools offered, and the messages. */
export type AgentRequest = {
  preset: string | undefined;
  tools: string[];
  messages: { role: string; content?: string; toolCallId?: string; toolCalls?: ToolCall[] }[];
};

/** What the model streams back: tokens of text, or tool calls. Its reply ends once `until` resolves, or is cut short if it rejects. */
export type AgentReply = { tokens?: string[]; toolCalls?: ToolCall[]; until?: Promise<void> };

export const network = {
  offline: false,
  // What the phone is connected by while it isn't offline.
  transport: 'WIFI' as 'WIFI' | 'CELLULAR',
  // A test can hold the phone's answers to reads of the network's state until it resolves this promise.
  stateHeld: undefined as Promise<void> | undefined,
  requests: [] as Request[],
  unexpected: [] as string[],
  // The refresh token the content API still accepts.
  validRefreshToken: 'firebase-refresh-1',
  contentApiDown: false,
  pendingEmailLinks: new Map<string, string>(),
  // Firebase refuses even the right password after too many wrong ones.
  passwordsLocked: false,
  accountDeleteFails: false,
  // Rejects every ID token, even a fresh one.
  accountDeleteRejects: false,
  // A test can hold every reply until it resolves this promise.
  held: undefined as Promise<void> | undefined,
  // Or hold only the requests to paths ending in `path`.
  heldPath: undefined as { path: string; until: Promise<void> } | undefined,
  // The model behind the content API's completion presets, answering with the text it would return.
  model: undefined as ((preset: string, prompt: string) => string) | undefined,
  // The model behind the content API's streamed completions, such as Study AI's.
  agent: undefined as ((request: AgentRequest) => AgentReply) | undefined,
  modelFails: false,
  // The content API's capture-suggest reply, already filtered as the API filters the model's.
  suggest: undefined as ((capture: any) => unknown) | undefined,
  suggestFails: undefined as 400 | 502 | undefined,
  // The ids of the caller's notes nearest in meaning to the text, nearest first, as the content API's vector
  // search finds them before leaving any out. Undefined answers 404, as while the server's graph is off.
  nearest: undefined as ((text: string) => string[]) | undefined,
  relatedFails: false,
  // The reports of AI text the content API has emailed on, each as it read it.
  reports: [] as unknown[],
  // The status it refuses a report with, such as 404 from one released before it took them.
  reportFails: undefined as 404 | 429 | 500 | 503 | undefined,
  // The content API's sync endpoints answer 503 until a test gives them a server.
  server: undefined as ContentServer | undefined,
};

// --- The app's own text size module ------------------------------------------

/** What Android draws a size at. From Android 14 the larger the size the less it grows, and 100 points not at all. */
export function androidGrown(size: number) {
  const more = Dimensions.get('window').fontScale - 1;
  return Number(Platform.Version) < 34 || more <= 0 ? size * (1 + more) : size * (1 + more * Math.max(0, 1 - size / 100));
}

const androidTextSize = {
  grown: androidGrown,
  sizeGrownTo(points: number) {
    let [low, high] = [0, points * 2];
    for (let i = 0; i < 60; i++) {
      const middle = (low + high) / 2;
      if (androidGrown(middle) < points) low = middle;
      else high = middle;
    }
    return high;
  },
};

export const fakeTextSize = {
  get TextSize() {
    return Platform.OS === 'android' ? androidTextSize : null;
  },
};

// --- expo-network --------------------------------------------------------------

type NetworkState = { isConnected: boolean; isInternetReachable: boolean; type: string };

const connectivityListeners = new Set<(state: NetworkState) => void>();

const connectivity = (): NetworkState => ({
  isConnected: !network.offline,
  isInternetReachable: !network.offline,
  type: network.offline ? 'NONE' : network.transport,
});

/** Turns the phone's network off or on, as the user would, and tells the app. */
export function setOffline(offline: boolean) {
  network.offline = offline;
  reportConnectivity();
}

/** Tells the app of the network as it is, as Android also does when only the signal has changed. */
export function reportConnectivity() {
  for (const listener of connectivityListeners) listener(connectivity());
}

export const fakeNetwork = {
  NetworkStateType: { NONE: 'NONE', WIFI: 'WIFI', CELLULAR: 'CELLULAR' },
  getNetworkStateAsync: async () => {
    await network.stateHeld;
    return connectivity();
  },
  addNetworkStateListener(listener: (state: NetworkState) => void) {
    connectivityListeners.add(listener);
    return { remove: () => connectivityListeners.delete(listener) };
  },
};

// --- The content API's sync endpoints ------------------------------------------

export type { ContentServer };

/** The signed-in user's documents on the content API. */
export const contentServer = () => serverFor(user.id);

// When each ID token Firebase issued expires.
const idTokenExpiry = new Map<string, number>();

const issue = (n: number) => {
  idTokenExpiry.set(`firebase-id-${n}`, Date.now() + 3600 * 1000);
  return { idToken: `firebase-id-${n}`, refreshToken: `firebase-refresh-${n}`, expiresIn: '3600' };
};

export const acceptIdToken = (idToken: string) => idTokenExpiry.set(idToken, Date.now() + 3600 * 1000);

const valid = (idToken: unknown) => typeof idToken === 'string' && (idTokenExpiry.get(idToken) ?? 0) > Date.now();

// Any other kind of report is read as one of an answer.
const reportKinds = ['answer', 'quizQuestion', 'noteChanges', 'rewrite', 'newTags', 'connectionReason', 'question', 'conversationName'];

function contentApi(req: Request): Reply | undefined {
  if (network.contentApiDown) return { status: 503 };
  const path = req.url.pathname.replace(new URL(env.contentApiUrl).pathname, '');
  switch (`${req.method} ${path}`) {
    case 'POST /authenticate':
      return valid(req.body?.firebaseToken)
        ? { status: 200, body: { user, token: req.body.firebaseToken } }
        : { status: 401, body: { error: 'Invalid Firebase token' } };
    case 'POST /authenticate/refresh': {
      if (req.body?.refreshToken !== network.validRefreshToken) return { status: 401, body: { error: 'Invalid or expired refresh token' } };
      const n = Number(network.validRefreshToken.split('-').pop()) + 1;
      network.validRefreshToken = `firebase-refresh-${n}`;
      const { idToken, refreshToken } = issue(n);
      return { status: 200, body: { token: idToken, refreshToken, expiresIn: 3600 } };
    }
    case 'POST /authenticate/email-link':
      if (!req.body?.email || req.body?.continueUrl !== env.emailLinkUrl) return { status: 400, body: { error: 'Missing email' } };
      network.pendingEmailLinks.set('oob-code-1', req.body.email);
      return { status: 200 };
    case 'POST /account/delete':
      if (network.accountDeleteRejects || !valid(req.headers['x-user-auth'])) return { status: 401, body: { error: 'Missing authentication token.' } };
      if (network.accountDeleteFails) return { status: 500 };
      network.server?.deleteAll();
      return { status: 204 };
    case 'POST /ai/completion': {
      if (!valid(req.headers['x-user-auth'])) return { status: 401, body: { error: 'Missing authentication token.' } };
      if (req.body?.preset === 'capture-suggest') {
        const capture = req.body.capture;
        if (!capture) return { status: 400, body: { error: 'Capture is required' } };
        if (![undefined, null, 'flashcard', 'cloze'].includes(capture.kind)) return { status: 400, body: { error: 'Kind must be flashcard, cloze or null' } };
        if (network.suggestFails) return { status: network.suggestFails, body: { error: 'The AI reply could not be used.' } };
        if (!network.suggest) return { status: 503 };
        return { status: 200, body: { text: JSON.stringify(network.suggest(capture)) } };
      }
      const [message] = req.body?.messages ?? [];
      if (message?.role !== 'user' || typeof message.content !== 'string') return { status: 400, body: { error: 'Messages is required' } };
      if (network.modelFails) return { status: 500 };
      if (!network.model) return { status: 503 };
      return { status: 200, body: { text: network.model(req.body.preset, message.content) } };
    }
    case 'POST /ai/completion/stream': {
      if (!valid(req.headers['x-user-auth'])) return { status: 401, body: { error: 'Missing authentication token.' } };
      const { preset, messages, tools = [] } = req.body ?? {};
      if (!Array.isArray(messages) || messages.length === 0) return { status: 400, body: { error: 'Messages is required' } };
      if (!network.agent) return { status: 503 };
      const offered = (tools as { name: string }[]).map((tool) => tool.name);
      const reply = network.agent({ preset, tools: offered, messages });
      const unoffered = (reply.toolCalls ?? []).filter((call) => !offered.includes(call.name));
      if (unoffered.length) throw new Error(`The model can't call ${unoffered.map((call) => call.name).join(', ')}, which wasn't offered`);
      return { status: 200, stream: streamed(reply, req.signal) };
    }
    case 'POST /ai/report': {
      if (network.reportFails) return { status: network.reportFails };
      if (!valid(req.headers['x-user-auth'])) return { status: 401, body: { error: 'Missing authentication token.' } };
      if (typeof req.body?.answer !== 'string' || !req.body.answer.trim()) return { status: 400, body: { error: 'Answer is required' } };
      network.reports.push({ ...req.body, kind: reportKinds.includes(req.body.kind) ? req.body.kind : 'answer' });
      return { status: 204 };
    }
    case 'POST /notes/related': {
      if (!valid(req.headers['x-user-auth'])) return { status: 401, body: { error: 'Missing authentication token.' } };
      if (!network.nearest) return { status: 404, body: { error: 'Related notes are off on this server.' } };
      const { noteId, title, content, exclude = [], count = 10 } = req.body ?? {};
      const byText = typeof title === 'string' || typeof content === 'string';
      if (!noteId && !byText) return { status: 400, body: { error: 'A noteId, or a title or content, is required.' } };
      if (!Number.isInteger(count) || count < 1 || count > 50) return { status: 400, body: { error: 'Count must be from 1 to 50.' } };
      if (network.relatedFails) return { status: 500 };
      const text = [title, content]
        .filter((part) => typeof part === 'string' && part.trim())
        .map((part) => part.trim())
        .join('\n\n');
      // Empty text has no embedding, so nothing is near it.
      const ids = (byText && !text ? [] : network.nearest(text))
        .filter((id) => id !== noteId && !exclude.includes(id))
        .slice(0, count);
      return { status: 200, body: { notes: ids.map((id, i) => ({ id, similarity: 0.9 - i / 100 })) } };
    }
    case 'POST /sync/pull':
    case 'POST /sync/push': {
      if (!network.server) return { status: 503 };
      if (!valid(req.headers['x-user-auth'])) return { status: 401, body: { error: 'Missing authentication token.' } };
      return path === '/sync/pull' ? network.server.pull(req.body) : network.server.push(req.body);
    }
  }
  return undefined;
}

const encoder = new TextEncoder();

// As the endpoint sends them: each token, then any tool calls, as an event of its own, and [DONE] once the reply ends.
function streamed({ tokens = [], toolCalls, until }: AgentReply, signal?: AbortSignal) {
  const events = [...tokens.map((token) => JSON.stringify(token)), ...(toolCalls ? [JSON.stringify({ __tool_calls: toolCalls })] : [])];
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      signal?.addEventListener('abort', () => controller.error(new DOMException('The operation was aborted.', 'AbortError')));
      try {
        for (const event of events) controller.enqueue(encoder.encode(`data: ${event}\n\n`));
        const finished = await Promise.resolve(until).then(() => true, () => false);
        if (finished) controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      } catch {
        // The stream errors once the request is aborted, and enqueuing then throws.
      }
    },
  });
}

function firebase(req: Request): Reply | undefined {
  if (req.url.searchParams.get('key') !== env.firebaseApiKey) return { status: 400, body: { error: { message: 'API key not valid' } } };
  switch (`${req.method} ${req.url.pathname}`) {
    case 'POST /v1/accounts:signInWithIdp': {
      const post = new URLSearchParams(req.body?.postBody);
      if (!req.body?.returnSecureToken || !req.body?.requestUri) return { status: 400, body: { error: { message: 'MISSING_REQUEST_URI' } } };
      if (post.get('providerId') === 'google.com' && post.get('id_token') === 'google-id-token') return { status: 200, body: issue(1) };
      if (
        post.get('providerId') === 'apple.com' &&
        post.get('id_token') === 'apple-identity-token' &&
        apple.hashedNonce !== undefined &&
        sha256(post.get('nonce') ?? '') === apple.hashedNonce
      )
        return { status: 200, body: issue(1) };
      return { status: 400, body: { error: { message: 'INVALID_IDP_RESPONSE' } } };
    }
    case 'POST /v1/accounts:signInWithEmailLink': {
      const email = network.pendingEmailLinks.get(req.body?.oobCode);
      if (!email) return { status: 400, body: { error: { message: 'INVALID_OOB_CODE' } } };
      if (email !== req.body?.email) return { status: 400, body: { error: { message: 'INVALID_EMAIL' } } };
      network.pendingEmailLinks.delete(req.body.oobCode);
      return { status: 200, body: issue(1) };
    }
    case 'POST /v1/accounts:signInWithPassword': {
      if (network.passwordsLocked) return { status: 400, body: { error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account has been temporarily disabled.' } } };
      // Firebase reads an address in any case.
      if (req.body?.email?.toLowerCase() !== reviewer.email || req.body?.password !== reviewer.password)
        return { status: 400, body: { error: { message: 'INVALID_LOGIN_CREDENTIALS' } } };
      // Without returnSecureToken, Firebase answers with no refresh token.
      const { idToken, refreshToken, expiresIn } = issue(1);
      return { status: 200, body: req.body.returnSecureToken ? { idToken, refreshToken, expiresIn } : { idToken } };
    }
  }
  return undefined;
}

export const fakeFetch = async (
  input: string,
  init: { method?: string; headers?: HeadersInit; body?: string; signal?: AbortSignal } = {},
) => {
  // fetch sends nothing for a request already aborted.
  if (init.signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, key) => {
    headers[key] = value;
  });
  const req: Request = {
    method: init.method ?? 'GET',
    url: new URL(input),
    headers,
    body: init.body && headers['content-type'] === 'application/json' ? JSON.parse(init.body) : undefined,
    signal: init.signal,
  };
  network.requests.push(req);
  await network.held;
  if (network.heldPath && req.url.pathname.endsWith(network.heldPath.path)) await network.heldPath.until;
  if (network.offline) throw new TypeError('Network request failed');
  const reply = input.startsWith(env.contentApiUrl)
    ? contentApi(req)
    : req.url.origin === 'https://identitytoolkit.googleapis.com'
      ? firebase(req)
      : undefined;
  if (!reply) {
    network.unexpected.push(`${req.method} ${input}`);
    return new Response(null, { status: 404 });
  }
  if (reply.stream) return new Response(reply.stream, { status: reply.status, headers: { 'Content-Type': 'text/event-stream' } });
  return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
    status: reply.status,
    headers: { 'Content-Type': 'application/json' },
  });
};

export function resetFakes() {
  secureStore.clear();
  secureStoreAccessible.clear();
  secureStoreReads.held = undefined;
  secureStoreReads.heldKey = undefined;
  secureStoreReads.fail = false;
  secureStoreReads.failKey = undefined;
  secureStoreWrites.held = undefined;
  secureStoreWrites.failSets = false;
  secureStoreWrites.failDeletes = false;
  Object.assign(updates, noUpdates);
  google.cancels = false;
  google.fails = undefined;
  google.idToken = 'google-id-token';
  google.options = undefined;
  apple.available = true;
  apple.cancels = false;
  apple.hashedNonce = undefined;
  network.offline = false;
  network.transport = 'WIFI';
  network.stateHeld = undefined;
  network.requests = [];
  network.unexpected = [];
  network.validRefreshToken = 'firebase-refresh-1';
  network.contentApiDown = false;
  network.pendingEmailLinks.clear();
  network.passwordsLocked = false;
  digests.held = undefined;
  network.accountDeleteFails = false;
  network.accountDeleteRejects = false;
  network.held = undefined;
  network.heldPath = undefined;
  network.model = undefined;
  network.agent = undefined;
  network.modelFails = false;
  network.suggest = undefined;
  network.suggestFails = undefined;
  network.nearest = undefined;
  network.relatedFails = false;
  network.reports = [];
  network.reportFails = undefined;
  network.server = undefined;
  Object.assign(clipboard, { text: '', fails: false });
  connectivityListeners.clear();
  idTokenExpiry.clear();
  speech.permission = 'granted';
  speech.permissionRequests = 0;
  speech.permissionHeld = undefined;
  speech.onDevice = true;
  speech.locales = ['en-GB', 'en-US', 'fr-FR'];
  speech.installed = ['en-US', 'fr-FR'];
  speech.serverOnly = [];
  speech.onDeviceCheckHeld = undefined;
  speech.localesFail = false;
  speech.localesHeld = undefined;
  speech.download = 'download_success';
  speech.downloadsRequested = [];
  speech.listening = false;
  speech.endHeld = undefined;
  speech.startedWith = [];
  speech.iosStopRepeats = 'phrase';
  speech.androidStopPhrase = undefined;
  speech.phrases = [];
  notifications.permission = 'undetermined';
  notifications.answer = 'granted';
  notifications.prompts = 0;
  notifications.channels.clear();
  notifications.scheduled = [];
  notifications.scheduleFails = false;
  notifications.cancelFails = false;
  notifications.lastResponse = null;
  notificationTapListeners.clear();
  timePicker.shown = undefined;
  appearance.phone = 'light';
  relaunchAppearance();
  hideKeyboard();
}

import { env, fakeFetch, network, resetFakes } from './fakes';

process.env.EXPO_PUBLIC_CONTENT_API_URL = env.contentApiUrl;
process.env.EXPO_PUBLIC_FIREBASE_API_KEY = env.firebaseApiKey;
process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = env.googleWebClientId;
process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = env.googleIosClientId;
process.env.EXPO_PUBLIC_EMAIL_LINK_URL = env.emailLinkUrl;

// Libraries see what React Native gives them: no sign of Node, and a navigator without a userAgent.
delete (process as { versions?: object }).versions;
delete (globalThis as { navigator?: Navigator }).navigator;
require('react-native/Libraries/Core/setUpNavigator');

jest.mock('expo-secure-store', () => require('./fakes').fakeSecureStore);
jest.mock('expo-updates', () => require('./fakes').fakeUpdates);
jest.mock('expo-clipboard', () => require('./fakes').fakeClipboard);
jest.mock('expo-crypto', () => require('./fakes').fakeCrypto);
jest.mock('expo-apple-authentication', () => require('./fakes').fakeAppleAuthentication);
jest.mock('@react-native-google-signin/google-signin', () => require('./fakes').fakeGoogleSignin);
jest.mock('expo-speech-recognition', () => require('./fakes').fakeSpeechRecognition);
jest.mock('../../modules/on-device-speech', () => require('./fakes').fakeOnDeviceSpeech);
jest.mock('../../modules/text-size', () => require('./fakes').fakeTextSize);
jest.mock('expo-network', () => require('./fakes').fakeNetwork);
jest.mock('expo-notifications', () => require('./fakes').fakeNotifications);
jest.mock('@react-native-community/datetimepicker', () => require('./fakes').fakeDateTimePicker);
jest.mock('react-native/Libraries/Utilities/dismissKeyboard', () => require('./fakes').fakeDismissKeyboard);
jest.mock('react-native/Libraries/Utilities/NativeAppearance', () => require('./fakes').fakeAppearance);
// React Native's preset fixes useColorScheme at light; the real one reads the fake appearance.
jest.unmock('react-native/Libraries/Utilities/useColorScheme');
jest.mock('react-native/Libraries/Components/StatusBar/NativeStatusBarManagerIOS', () => require('./fakes').fakeStatusBarManager);
jest.mock('react-native/Libraries/Components/StatusBar/NativeStatusBarManagerAndroid', () => require('./fakes').fakeStatusBarManager);
// Jest resolves files as iOS does, where the library draws nothing.
jest.mock('expo-navigation-bar', () => require('../../node_modules/expo-navigation-bar/build/NavigationBar.android'));
jest.mock('../../node_modules/expo-navigation-bar/build/ExpoNavigationBar', () => require('./fakes').fakeNavigationBar);

// React Native's preset gives a screen as large as a tablet's.
const { Dimensions } = require('react-native') as typeof import('react-native');
Dimensions.set({ window: Dimensions.get('window'), screen: { width: 390, height: 844, scale: 3, fontScale: 1 } });

beforeEach(() => {
  resetFakes();
  globalThis.fetch = fakeFetch as unknown as typeof fetch;
});

afterEach(() => {
  expect(network.unexpected).toEqual([]);
});

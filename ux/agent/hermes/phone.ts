// Gives Hermes the phone's globals as the app does: from React Native's and Expo's own setup, then the app's.
require('./expoNative');
require('expo');

const { differencesFromPhone } = require('./globals') as typeof import('./globals');

export const differences = differencesFromPhone();

require('../../mobileapp/src/webGlobals');

export const productionContentApiUrl = 'https://sync.memorylab.co/api';

// Expo inlines EXPO_PUBLIC_ variables only where they are read by their full name.
export const authConfig = {
  contentApiUrl: process.env.EXPO_PUBLIC_CONTENT_API_URL ?? productionContentApiUrl,
  firebaseAuthUrl: process.env.EXPO_PUBLIC_FIREBASE_AUTH_URL ?? 'https://identitytoolkit.googleapis.com/v1',
  firebaseApiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '',
  googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '',
  googleIosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  emailLinkUrl: process.env.EXPO_PUBLIC_EMAIL_LINK_URL ?? '',
  // The stores' review accounts, named by hash so that the app doesn't publish their addresses.
  storeReviewers: process.env.EXPO_PUBLIC_STORE_REVIEWERS ?? '',
};

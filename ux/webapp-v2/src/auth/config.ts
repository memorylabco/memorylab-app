const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);

export const contentApiUrl = local ? 'http://localhost:7072/api' : import.meta.env.VITE_CONTENT_API_URL;

export const connectorUrl = `${contentApiUrl}/mcp`;

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

import type { ConfigContext, ExpoConfig } from 'expo/config';

// Native sign-in settings come from the environment, so the app builds without the owner's accounts.
export default ({ config }: ConfigContext): ExpoConfig => {
  const plugins = [...(config.plugins ?? [])];
  const ios = { ...config.ios };
  const android = { ...config.android };

  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (iosClientId) {
    const iosUrlScheme = `com.googleusercontent.apps.${iosClientId.replace(/\.apps\.googleusercontent\.com$/, '')}`;
    plugins.push(['@react-native-google-signin/google-signin', { iosUrlScheme }]);
  }

  const emailLinkUrl = process.env.EXPO_PUBLIC_EMAIL_LINK_URL;
  if (emailLinkUrl) {
    const host = new URL(emailLinkUrl).host;
    ios.associatedDomains = [...(ios.associatedDomains ?? []), `applinks:${host}`];
    android.intentFilters = [
      ...(android.intentFilters ?? []),
      {
        action: 'VIEW',
        autoVerify: true,
        // Firebase serves its web sign-in pages on the same host.
        data: [{ scheme: 'https', host, pathPrefix: '/__/auth/links' }],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ];
  }

  return { ...config, name: config.name ?? 'Memory Lab', slug: config.slug ?? 'memorylab', plugins, ios, android };
};

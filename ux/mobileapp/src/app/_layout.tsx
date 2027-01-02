import '@/webGlobals';

import { useFonts } from 'expo-font';
import { NavigationBar } from 'expo-navigation-bar';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, useColorScheme, View } from 'react-native';

import { useAiAnswered } from '@/ai/useAi';
import { AuthProvider, useAuth } from '@/auth/AuthProvider';
import { AuthButton, AuthScreen, ErrorMessage, styles } from '@/auth/ui';
import { Text } from '@/components/Text';
import { Message } from '@/components/Message';
import { deviceName } from '@/deviceName';
import { useOnboardingCompleted } from '@/onboarding/useOnboardingCompleted';
import { DailyReminders } from '@/reminders/dailyReminder';
import { ReminderOfferProvider, useOfferedIn, useReminderOfferStore } from '@/reminders/reminderOffered';
import { ChangedByLaterVersion, openAppDatabase } from '@/storage/appDatabase';
import { ContentSync } from '@/sync/useContentSync';
import { useFirstSyncFinished } from '@/sync/useFirstSync';
import { dark, fontAssets, light } from '@/theme';
import { useThemeChoice } from '@/themeChoice';
import { NeedsUpdate } from '@/update/NeedsUpdate';

SplashScreen.preventAutoHideAsync();

export const unstable_settings = {
  anchor: '(tabs)',
};

// iOS asks the screen for its status bar's style, and never React Native's status bar. On Android, a style given to one
// screen would leave the rest with white text.
const signInOptions = Platform.select({ ios: { statusBarStyle: 'light' as const } });

function navigationTheme(scheme: 'light' | 'dark') {
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const colors = scheme === 'dark' ? dark : light;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      background: colors.background,
      card: colors.card,
      text: colors.ink,
      border: colors.border,
    },
  };
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <Routes />
    </AuthProvider>
  );
}

function Routes() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const { status, user, readSessionAgain } = useAuth();
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const [database, setDatabase] = useState<'opening' | 'ready' | Error>('opening');
  // Drawing before the theme is applied would flash the phone's appearance.
  const theme = useThemeChoice();
  const reminderOffer = useReminderOfferStore();
  const reminderOffered = useOfferedIn(reminderOffer);
  const ready =
    (fontsLoaded || fontError != null) && database !== 'opening' && status !== 'loading' && theme !== undefined && reminderOffered !== undefined;
  const firstSynced = useFirstSyncFinished(database === 'ready' ? user?.id : undefined);
  const aiAnswered = useAiAnswered(database === 'ready' && firstSynced ? user?.id : undefined);
  const onboarded = useOnboardingCompleted(database === 'ready' && firstSynced ? user?.id : undefined);
  // Each stage after signing in opens only once the one before it has finished.
  const stage =
    status !== 'signedIn'
      ? 'signedOut'
      : !firstSynced
        ? 'firstSync'
        : !aiAnswered
          ? 'useAi'
          : !onboarded
            ? 'onboarding'
            : !reminderOffered
              ? 'reminder'
              : 'app';

  useEffect(() => {
    openAppDatabase().then(
      () => setDatabase('ready'),
      (error: Error) => setDatabase(error),
    );
  }, []);

  useEffect(() => {
    if (ready) {
      SplashScreen.hide();
    }
  }, [ready]);

  if (!ready) return null;
  if (database instanceof ChangedByLaterVersion) return <NeedsUpdate />;
  if (database instanceof Error) return <Text>Memory Lab could not open its database: {database.message}</Text>;
  if (status === 'unreadable') {
    return (
      <AuthScreen>
        <View style={styles.body}>
          <ErrorMessage>Memory Lab couldn't read your sign-in from this {deviceName()}.</ErrorMessage>
        </View>
        <AuthButton label="Try again" variant="light" onPress={readSessionAgain} />
      </AuthScreen>
    );
  }

  return (
    <ReminderOfferProvider value={reminderOffer}>
      <ThemeProvider value={navigationTheme(scheme)}>
        {/* Before the screens, as the bars mounted last win and sign-in has its own. */}
        <StatusBar style="auto" />
        <NavigationBar style="auto" />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={stage === 'app'}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="capture" options={{ presentation: 'modal' }} />
            <Stack.Screen name="study-ai" options={{ presentation: 'modal' }} />
            <Stack.Screen name="delete-account" />
            <Stack.Screen name="dictation-language" />
            <Stack.Screen name="notes-per-session" />
            <Stack.Screen name="target-recall" />
            <Stack.Screen name="ai-mode" />
            <Stack.Screen name="longest-gap" />
            <Stack.Screen name="theme" />
            <Stack.Screen name="quiz" options={{ presentation: 'fullScreenModal' }} />
            <Stack.Screen name="revision" options={{ presentation: 'fullScreenModal' }} />
            <Stack.Screen name="deck/[id]" />
            <Stack.Screen name="new-deck" options={{ presentation: 'modal' }} />
            <Stack.Screen name="search" options={{ animation: 'fade' }} />
            <Stack.Screen name="all-notes" />
            <Stack.Screen name="pages" />
            <Stack.Screen name="tags" />
            <Stack.Screen name="page/[id]" />
            <Stack.Screen name="note/[id]" dangerouslySingular />
            <Stack.Screen name="connect/[id]" options={{ presentation: 'modal' }} />
          </Stack.Protected>
          <Stack.Protected guard={stage === 'useAi'}>
            <Stack.Screen name="use-ai" />
          </Stack.Protected>
          <Stack.Protected guard={stage === 'onboarding'}>
            <Stack.Screen name="onboarding" />
          </Stack.Protected>
          <Stack.Protected guard={stage === 'reminder'}>
            <Stack.Screen name="reminder" />
          </Stack.Protected>
          <Stack.Protected guard={stage === 'firstSync'}>
            <Stack.Screen name="first-sync" />
          </Stack.Protected>
          <Stack.Protected guard={stage === 'signedOut'}>
            <Stack.Screen name="sign-in" options={signInOptions} />
            <Stack.Screen name="email-sign-in" options={signInOptions} />
            <Stack.Screen name="email-link" options={signInOptions} />
          </Stack.Protected>
        </Stack>
        {status === 'signedIn' && <ContentSync />}
        {status === 'signedIn' && <Message />}
        <DailyReminders />
      </ThemeProvider>
    </ReminderOfferProvider>
  );
}

import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { chooseDictationLanguage, iosRecognisesOnDevice, languageName, useDictationLanguage } from '@/capture/dictationLanguage';
import { goBack } from '@/components/goBack';
import { BackIcon, CheckIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';
import { fonts, useColors } from '@/theme';

type Languages = { all: string[]; downloaded: Set<string> };

// iOS also lists the languages it recognises only on Apple's servers.
async function onDeviceOnly(languages: string[]): Promise<string[]> {
  const onDevice = await Promise.all(languages.map(iosRecognisesOnDevice));
  return languages.filter((_, index) => onDevice[index]);
}

async function readLanguages(): Promise<Languages | null> {
  try {
    const { locales, installedLocales } = await ExpoSpeechRecognitionModule.getSupportedLocales({});
    const offered = Platform.OS === 'ios' ? await onDeviceOnly(locales) : locales;
    if (offered.length === 0) return null;
    const all = [...offered].sort((a, b) => languageName(a).localeCompare(languageName(b)));
    return { all, downloaded: new Set(installedLocales) };
  } catch {
    return null;
  }
}

const downloadLater = {
  download_scheduled: (name: string) => `This ${deviceName()} will download ${name}, perhaps once it’s on Wi-Fi. Dictation can use it after that.`,
  opened_dialog: (name: string) => `Download ${name} in the window the ${deviceName()} opened. Dictation can use it after that.`,
};

export default function DictationLanguageScreen() {
  const colors = useColors();
  const router = useRouter();
  const chosen = useDictationLanguage();
  const [languages, setLanguages] = useState<Languages | null | 'reading'>('reading');
  const [picking, setPicking] = useState<string | null>(null);
  // Two taps can land before the screen re-renders with the first disabled.
  const pickingNow = useRef(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const read = await readLanguages();
    setLanguages(read);
    return read;
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A download the phone finishes in its own window, or later, shows once the app is back in front.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void refresh().then((read) => {
        if (chosen && read?.downloaded.has(chosen)) setMessage(null);
      });
    });
    return () => subscription.remove();
  }, [refresh, chosen]);

  async function pick(language: string) {
    if (pickingNow.current) return;
    pickingNow.current = true;
    setPicking(language);
    setMessage(null);
    const name = languageName(language);
    try {
      // A queued download may have finished since the list was read.
      if ((await refresh())?.downloaded.has(language)) {
        await keep(language);
        return;
      }
      let status: keyof typeof downloadLater | 'download_success';
      try {
        ({ status } = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale: language }));
      } catch {
        setMessage(`This ${deviceName()} couldn’t download ${name}. Try again, or pick another language.`);
        return;
      }
      if (!(await keep(language))) return;
      if (status === 'download_success') await refresh();
      else setMessage(downloadLater[status](name));
    } finally {
      pickingNow.current = false;
      setPicking(null);
    }
  }

  async function keep(language: string) {
    try {
      await chooseDictationLanguage(language);
      return true;
    } catch {
      setMessage(`Memory Lab couldn’t keep this choice on the ${deviceName()}. Try again.`);
      return false;
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to profile" onPress={() => goBack(router, '/profile')} style={styles.back}>
          <BackIcon color={colors.ink} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          Dictation language
        </Text>
        <Text style={[styles.text, { color: colors.secondary }]}>
          Dictation listens on this {deviceName()} only, in a language it can recognise offline.
        </Text>

        {chosen === null && languages !== null && !message && (
          <Text accessibilityRole="alert" style={[styles.message, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            Memory Lab couldn’t read the dictation language on this {deviceName()}. Pick one to set it.
          </Text>
        )}
        {message && (
          <Text accessibilityRole="alert" style={[styles.message, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            {message}
          </Text>
        )}

        {languages === 'reading' ? (
          <ActivityIndicator color={colors.secondary} />
        ) : languages === null ? (
          chosen !== undefined && (
            <Text style={[styles.text, { color: colors.ink }]}>
              {chosen === null
                ? `This ${deviceName()} can’t list the languages it recognises offline, and Memory Lab couldn’t read the dictation language on it.`
                : `This ${deviceName()} can’t list the languages it recognises offline, so dictation stays in ${languageName(chosen)}.`}
            </Text>
          )
        ) : (
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Dictation language"
            style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            {languages.all.map((language, index) => {
              const checked = language === chosen;
              const busy = picking === language;
              return (
                <Pressable
                  key={language}
                  accessibilityRole="radio"
                  accessibilityLabel={languageName(language)}
                  accessibilityState={{ checked, busy, disabled: picking !== null }}
                  disabled={picking !== null}
                  onPress={() => void pick(language)}
                  style={[
                    styles.row,
                    { backgroundColor: checked ? colors.picked : colors.card },
                    index > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
                  ]}
                >
                  <View style={styles.rowText}>
                    <Text style={[styles.rowLabel, { color: colors.ink }]}>{languageName(language)}</Text>
                    {!languages.downloaded.has(language) && (
                      <Text style={[styles.meta, { color: colors.secondary }]}>Not downloaded</Text>
                    )}
                  </View>
                  {busy ? <ActivityIndicator color={colors.secondary} /> : checked && <CheckIcon color={colors.ink} />}
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20 },
  content: { gap: 14, paddingTop: 8, paddingBottom: 24, width: '100%', maxWidth: 560, alignSelf: 'center' },
  back: { width: 44, height: 44, borderRadius: 22, marginLeft: -8, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 },
  text: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  message: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, padding: 12, borderRadius: 12 },
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8 },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontFamily: fonts.bodySemiBold, fontSize: 15 },
  meta: { fontFamily: fonts.body, fontSize: 13 },
});

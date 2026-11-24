import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAccount } from '@/account/useAccount';
import { languageName, useDictationLanguage } from '@/capture/dictationLanguage';
import { ChevronIcon, ProfileIcon } from '@/components/icons';
import { documentsToPush } from '@/storage/content';
import { type Database } from '@/storage/database';
import { useContent } from '@/storage/useContent';
import { fonts, useColors, useIsTablet } from '@/theme';

const unsyncedCount = (db: Database, userId: string) => documentsToPush(db, userId).length;

export default function ProfileScreen() {
  const colors = useColors();
  const isTablet = useIsTablet();
  const router = useRouter();
  const { user, signOut } = useAccount();
  const unsynced = useContent(unsyncedCount);
  const dictationLanguage = useDictationLanguage();
  const dictationLanguageShown =
    dictationLanguage === null ? 'Couldn’t read' : dictationLanguage && languageName(dictationLanguage);
  const [warning, setWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFailed(false);
    try {
      await action();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function askToSignOut() {
    if (unsynced > 0) setWarning(true);
    else void run(signOut);
  }

  const dividedRow = [styles.row, styles.divided, { borderTopColor: colors.divider }];

  return (
    <SafeAreaView
      edges={isTablet ? ['top', 'bottom', 'right'] : ['top']}
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={[styles.content, !isTablet && styles.clearOfPlus]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          Profile
        </Text>

        <View style={[styles.card, styles.who, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.avatar, { backgroundColor: colors.accentTint }]}>
            <ProfileIcon color={colors.onAccentTint} />
          </View>
          <View style={styles.whoText}>
            <Text style={[styles.name, { color: colors.ink }]}>{user?.name}</Text>
            {user?.email ? <Text style={[styles.email, { color: colors.secondary }]}>{user.email}</Text> : null}
          </View>
        </View>

        <Text accessibilityRole="header" style={[styles.section, { color: colors.secondary }]}>
          App
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Dictation language${dictationLanguageShown ? `, ${dictationLanguageShown}` : ''}`}
            onPress={() => router.push('/dictation-language')}
            style={[styles.row, styles.valueRow]}
          >
            <Text style={[styles.rowLabel, styles.grow, { color: colors.ink }]}>Dictation language</Text>
            {dictationLanguageShown && (
              <Text style={[styles.value, { color: colors.secondary }]}>{dictationLanguageShown}</Text>
            )}
            <ChevronIcon color={colors.secondary} />
          </Pressable>
        </View>

        <Text accessibilityRole="header" style={[styles.section, { color: colors.secondary }]}>
          Account
        </Text>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {warning && unsynced > 0 ? (
            <View style={styles.warning}>
              <Text accessibilityRole="alert" style={[styles.warningText, { color: colors.ink }]}>
                {unsynced === 1 ? "1 change on this phone hasn't" : `${unsynced} changes on this phone haven't`} been
                uploaded yet. Signing out deletes {unsynced === 1 ? 'it' : 'them'}.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sign out anyway"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => run(signOut)}
                style={[styles.warningButton, { backgroundColor: colors.dangerFill }]}
              >
                <Text style={[styles.buttonLabel, { color: colors.onDangerFill }]}>Sign out anyway</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Stay signed in"
                onPress={() => setWarning(false)}
                style={[styles.warningButton, { borderColor: colors.border, borderWidth: 1.5 }]}
              >
                <Text style={[styles.buttonLabel, { color: colors.ink }]}>Stay signed in</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sign out"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={askToSignOut}
                style={styles.row}
              >
                <Text style={[styles.rowLabel, { color: colors.ink }]}>Sign out</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete account…"
                onPress={() => router.push('/delete-account')}
                style={dividedRow}
              >
                <Text style={[styles.rowLabel, styles.bold, { color: colors.danger }]}>Delete account…</Text>
              </Pressable>
            </>
          )}
        </View>
        {failed && (
          <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>
            Memory Lab couldn't sign you out. Try again.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 16, gap: 14, width: '100%', maxWidth: 560 },
  // The + button floats over the bottom of the scene.
  clearOfPlus: { paddingBottom: 96 },
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, paddingVertical: 12, paddingHorizontal: 14 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  whoText: { flexShrink: 1, gap: 1 },
  name: { fontFamily: fonts.bodyBold, fontSize: 15 },
  email: { fontFamily: fonts.body, fontSize: 13 },
  section: {
    marginTop: 4,
    paddingHorizontal: 4,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  row: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 14 },
  divided: { borderTopWidth: 1 },
  valueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 8 },
  grow: { flexGrow: 1, flexShrink: 1 },
  value: { fontFamily: fonts.body, fontSize: 15 },
  rowLabel: { fontFamily: fonts.bodySemiBold, fontSize: 15 },
  bold: { fontFamily: fonts.bodyBold },
  warning: { padding: 14, gap: 10 },
  warningText: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  warningButton: { height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: fonts.bodyBold, fontSize: 15 },
  error: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
});

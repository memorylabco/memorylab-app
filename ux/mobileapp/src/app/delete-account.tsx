import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAccount } from '@/account/useAccount';
import { goBack } from '@/components/goBack';
import { BackIcon, CheckIcon, WarningIcon } from '@/components/icons';
import { useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { fonts, useColors } from '@/theme';

export default function DeleteAccountScreen() {
  const colors = useColors();
  const large = useLargeText();
  const router = useRouter();
  const { deleteAccount } = useAccount();
  const [understood, setUnderstood] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);

  const back = () => goBack(router, '/profile');

  async function remove() {
    setDeleting(true);
    setFailed(false);
    try {
      await deleteAccount();
    } catch {
      setFailed(true);
      setDeleting(false);
    }
  }

  const canDelete = understood && !deleting;

  const actions = (
    <View style={styles.actions}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete my account"
        accessibilityState={{ disabled: !canDelete, busy: deleting }}
        disabled={!canDelete}
        onPress={() => void remove()}
        style={[styles.button, styles.delete, { backgroundColor: understood ? colors.dangerFill : colors.sunken }]}
      >
        {deleting && <ActivityIndicator color={colors.onDangerFill} />}
        <Text style={[styles.buttonLabel, { color: understood ? colors.onDangerFill : colors.secondary }]}>
          Delete my account
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Keep my account"
        accessibilityState={{ disabled: deleting }}
        disabled={deleting}
        onPress={back}
        style={[styles.button, { backgroundColor: colors.card, borderColor: colors.strongBorder, borderWidth: 1.5 }]}
      >
        <Text style={[styles.buttonLabel, { color: colors.ink }]}>Keep my account</Text>
      </Pressable>
    </View>
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to profile"
          accessibilityState={{ disabled: deleting }}
          disabled={deleting}
          onPress={back}
          style={styles.back}
        >
          <BackIcon color={colors.ink} />
        </Pressable>

        <View style={styles.intro}>
          <View style={[styles.badge, { backgroundColor: colors.dangerTint }]}>
            <WarningIcon color={colors.danger} />
          </View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            Delete your account?
          </Text>
          <Text style={[styles.text, { color: colors.ink }]}>
            This permanently deletes everything in Memory Lab, on every device, including the web app.
          </Text>
        </View>

        <Text style={[styles.small, { color: colors.secondary }]}>
          Your sign-in is disconnected from Memory Lab. Signing in again later starts a new, empty account.
        </Text>

        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel="I understand this can’t be undone."
          accessibilityState={{ checked: understood }}
          onPress={() => setUnderstood(!understood)}
          style={[styles.confirm, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <View
            style={[
              styles.box,
              understood ? { backgroundColor: colors.dangerFill } : { borderWidth: 2, borderColor: colors.secondary },
            ]}
          >
            {understood && <CheckIcon color={colors.onDangerFill} />}
          </View>
          <Text style={[styles.text, styles.confirmText, { color: colors.ink }]}>I understand this can’t be undone.</Text>
        </Pressable>

        {failed && (
          <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>
            Memory Lab couldn't delete your account. Check your connection and try again.
          </Text>
        )}
        {large && actions}
      </ScrollView>
      {!large && actions}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20, paddingBottom: 16 },
  content: { gap: 18, paddingTop: 8, width: '100%', maxWidth: 560, alignSelf: 'center' },
  back: { width: 44, height: 44, borderRadius: 22, marginLeft: -8, alignItems: 'center', justifyContent: 'center' },
  intro: { gap: 12 },
  badge: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 },
  text: { fontFamily: fonts.body, fontSize: 15, lineHeight: 23 },
  small: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  confirm: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1 },
  box: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  confirmText: { flexShrink: 1, lineHeight: 22 },
  error: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  actions: { gap: 10, width: '100%', maxWidth: 560, alignSelf: 'center' },
  button: { minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  delete: { minHeight: 58, borderRadius: 18 },
  buttonLabel: { flexShrink: 1, fontFamily: fonts.bodyBold, fontSize: 16, textAlign: 'center' },
});

import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SignOutFailed, SignOutWarning, useSignOut } from '@/account/SignOut';
import { useAccount } from '@/account/useAccount';
import { useConnectivity } from '@/capture/useConnectivity';
import { useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';
import { useContent } from '@/storage/useContent';
import { documentsReceived } from '@/sync/firstSync';
import { useSyncState } from '@/sync/syncState';
import { fonts, useColors } from '@/theme';

/** Shown in place of the tabs until the account's first sync on this phone has caught up with the server. */
export default function FirstSyncScreen() {
  const colors = useColors();
  const large = useLargeText();
  const { user } = useAccount();
  const signOut = useSignOut();
  const received = useContent(documentsReceived);
  const offline = useConnectivity() === 'offline';
  const { failing } = useSyncState();
  const count = received.toLocaleString('en');
  const unit = received === 1 ? 'item so far' : 'items so far';

  const account = (
    <>
      {signOut.failed && <SignOutFailed />}
      {signOut.warning ? (
        <View style={[styles.warning, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <SignOutWarning signOut={signOut} />
        </View>
      ) : (
        <View style={[styles.account, { borderTopColor: colors.divider }]}>
          {user?.email && <Text style={[styles.small, { color: colors.secondary }]}>Signed in as {user.email}. </Text>}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            accessibilityState={{ disabled: signOut.busy }}
            disabled={signOut.busy}
            hitSlop={12}
            onPress={signOut.ask}
          >
            <Text style={[styles.small, styles.link, { color: colors.link }]}>Sign out</Text>
          </Pressable>
        </View>
      )}
    </>
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          {offline ? 'Waiting for a connection' : failing ? 'Can’t get your notes yet' : 'Getting your notes'}
        </Text>
        <View accessible accessibilityLabel={`${count} ${unit}`} accessibilityLiveRegion="polite" style={styles.count}>
          <Text style={[styles.number, { color: colors.ink }]}>{count}</Text>
          <Text style={[styles.unit, { color: colors.secondary }]}>{unit}</Text>
        </View>
        <Text style={[styles.text, { color: colors.secondary }]}>
          {offline
            ? 'The rest download when you’re back online. Memory Lab opens once everything has arrived.'
            : failing
              ? 'Memory Lab keeps trying, and opens once everything has arrived.'
              : `This happens once on each ${deviceName()}. Memory Lab opens once everything has arrived.`}
        </Text>
        {large && account}
      </ScrollView>
      {!large && account}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 24, paddingBottom: 16 },
  body: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 18 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, textAlign: 'center' },
  count: { alignItems: 'center', gap: 2 },
  number: { fontFamily: fonts.display, fontSize: 48, lineHeight: 56 },
  unit: { fontFamily: fonts.bodySemiBold, fontSize: 14, lineHeight: 20 },
  text: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  account: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    paddingTop: 14,
    borderTopWidth: 1,
  },
  small: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  link: { fontFamily: fonts.bodyBold },
  warning: { borderRadius: 16, borderWidth: 1 },
});

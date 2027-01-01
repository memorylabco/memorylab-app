import { StyleSheet, View } from 'react-native';

import { unsyncedCount } from '@/account/SignOut';
import { useConnectivity } from '@/capture/useConnectivity';
import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { useSyncState } from './syncState';

function saying(offline: boolean, failing: boolean, caughtUp: boolean, unsynced: number): [string, string] {
  const waiting = `${unsynced} ${unsynced === 1 ? 'change is' : 'changes are'} waiting`;
  const saved = `${waiting}, saved on this ${deviceName()}.`;
  if (offline) {
    return ['Offline', unsynced ? `${saved} ${unsynced === 1 ? 'It syncs' : 'They sync'} once you’re back online.` : 'Nothing is waiting to sync.'];
  }
  if (failing) {
    return ['Can’t sync', `${unsynced ? saved : 'Changes from your other devices aren’t arriving.'} Memory Lab keeps trying.`];
  }
  if (unsynced) return ['Syncing…', `${waiting}.`];
  return caughtUp ? ['Synced', `Everything on this ${deviceName()} is synced.`] : ['Syncing…', 'Checking for changes from your other devices.'];
}

/** Whether what is on this phone has reached the account's other devices, and how many changes are waiting. */
export function SyncCard() {
  const colors = useColors();
  const offline = useConnectivity() === 'offline';
  const { failing, caughtUp } = useSyncState();
  const [title, detail] = saying(offline, failing, caughtUp, useContent(unsyncedCount));
  return (
    <View accessibilityLabel="Sync" style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.ink }]}>{title}</Text>
      <Text style={[styles.detail, { color: colors.secondary }]}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 2,
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  title: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  detail: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
});

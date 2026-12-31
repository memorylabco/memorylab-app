import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ChevronIcon, CloseIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { titleOf } from '@/notes/notes';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { mergeOffer, type Database, type MergeOffer } from '@memorylab/storage';

import { ConnectsToReading } from './ConnectsToReading';
import { hideMergeOffer, useHiddenMergeOffer } from './hiddenMergeOffer';
import { useLatestCapture } from './latestCapture';

/** Home's card for the phone's latest note: its offer to merge until that is answered or hidden, then what it connects to. */
export function LatestCaptureCard() {
  const noteId = useLatestCapture();
  const hidden = useHiddenMergeOffer();
  const offer = useContent(
    useCallback((db: Database, userId: string) => (noteId ? (mergeOffer(db, userId, noteId) ?? null) : null), [noteId]),
  );
  if (hidden === undefined) return null;
  if (offer && offer.connection.id !== hidden) return <MergeOfferCard offer={offer} />;
  return <ConnectsToReading />;
}

function MergeOfferCard({ offer }: { offer: MergeOffer }) {
  const colors = useColors();
  const router = useRouter();
  return (
    <View accessibilityLabel="Merge your new note" style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.top}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            {`Merge with “${titleOf(offer.kept)}”?`}
          </Text>
          <Text style={[styles.from, { color: colors.secondary }]}>
            {`Your note “${titleOf(offer.merged)}” may say the same as one you have.`}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hide the merge offer"
          onPress={() => void hideMergeOffer(offer.connection.id).catch(() => {})}
          hitSlop={4}
          style={styles.hide}
        >
          <CloseIcon color={colors.secondary} size={18} />
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Review the merge"
        onPress={() => router.push({ pathname: '/note/[id]', params: { id: offer.merged.id } })}
        style={[styles.row, { borderTopColor: colors.divider }]}
      >
        <Text style={[styles.review, { color: colors.link }]}>Review the merge</Text>
        <ChevronIcon color={colors.secondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  top: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingTop: 14,
    paddingLeft: 16,
    paddingBottom: 10,
  },
  heading: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  from: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  hide: {
    width: 44,
    height: 44,
    marginTop: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
  },
  review: {
    flex: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
});

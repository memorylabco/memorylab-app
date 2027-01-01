import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/Text';
import { DeckDetail } from '@/decks/DeckDetail';
import { DeckList } from '@/decks/DeckList';
import { fonts, useColors, useHasSplitView, useIsTablet } from '@/theme';

export default function DecksScreen() {
  const colors = useColors();
  const split = useHasSplitView();
  const isTablet = useIsTablet();
  const router = useRouter();
  const { deck: selected } = useLocalSearchParams<{ deck?: string }>();

  if (!split) {
    return (
      <SafeAreaView edges={isTablet ? ['top', 'bottom', 'right'] : ['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
        <DeckList compact={false} onOpen={(id) => router.push({ pathname: '/deck/[id]', params: { id } })} />
      </SafeAreaView>
    );
  }

  const select = (id: string | undefined) => router.setParams({ deck: id });

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'right']}
      style={[styles.screen, styles.panes, { backgroundColor: colors.background }]}
    >
      <View style={[styles.listPane, { borderRightColor: colors.border }]}>
        <DeckList compact selected={selected} onOpen={select} />
      </View>
      <View style={styles.detailPane}>
        {selected ? (
          <DeckDetail key={selected} deckId={selected} wide onDeleted={() => select(undefined)} />
        ) : (
          <View style={styles.empty}>
            <Text style={[styles.message, { color: colors.secondary }]}>Pick a deck to see its notes.</Text>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  panes: {
    flexDirection: 'row',
  },
  listPane: {
    width: 360,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  detailPane: {
    flex: 1,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 15,
  },
});

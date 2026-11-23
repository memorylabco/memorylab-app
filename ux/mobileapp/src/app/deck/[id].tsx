import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { goBack } from '@/components/goBack';
import { DeckDetail } from '@/decks/DeckDetail';
import { useColors, useIsTablet } from '@/theme';

export default function DeckScreen() {
  const colors = useColors();
  const isTablet = useIsTablet();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const back = () => goBack(router, '/decks');

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <DeckDetail deckId={id} wide={isTablet} onBack={back} onDeleted={back} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
});

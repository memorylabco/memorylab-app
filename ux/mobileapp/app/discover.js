import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Card from '../components/Card';
import { useTheme } from '../contexts/ThemeContext';

export default function DiscoverScreen() {
  const theme = useTheme();

  return (
    <ScrollView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {/* Your Revision Card */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <MaterialCommunityIcons name="head-cog-outline" size={20} color={theme.colors.primary} />
          <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>Your Revision</Text>
        </View>
        <Card>
          <View style={styles.cardContent}>
            <MaterialCommunityIcons name="check-circle" size={48} color="#4caf50" />
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>All caught up!</Text>
            <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]}>No notes due for review right now.</Text>
          </View>
        </Card>
      </View>

      {/* Recent Capture Card */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <MaterialCommunityIcons name="note-multiple-outline" size={20} color={theme.colors.primary} />
          <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>Recent Capture</Text>
        </View>
        <Card>
          <View style={styles.cardContent}>
            <MaterialCommunityIcons name="note-off-outline" size={48} color={theme.colors.textSecondary} />
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>No notes yet</Text>
            <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]}>Start capturing your learning moments.</Text>
          </View>
        </Card>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  section: {
    marginTop: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  cardContent: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 12,
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 14,
    textAlign: 'center',
  },
});

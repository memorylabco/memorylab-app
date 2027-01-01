import { Tabs } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';

import { DecksIcon, HomeIcon, PlusIcon, ProfileIcon, ReviseIcon } from '@/components/icons';
import { TabBar } from '@/components/TabBar';
import { useNewNote } from '@/studyAi/newNote';
import { CannotSync } from '@/sync/CannotSync';
import { useColors, useIsTablet } from '@/theme';

export default function TabsLayout() {
  const colors = useColors();
  const isTablet = useIsTablet();

  return (
    <View style={styles.root}>
      <Tabs
        tabBar={(props) =>
          isTablet ? (
            <TabBar {...props} />
          ) : (
            <>
              <PlusRow />
              <TabBar {...props} />
            </>
          )
        }
        screenOptions={{
          headerShown: false,
          tabBarPosition: isTablet ? 'left' : 'bottom',
          sceneStyle: { backgroundColor: colors.background },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: HomeIcon }} />
        <Tabs.Screen name="decks" options={{ title: 'Decks', tabBarIcon: DecksIcon }} />
        <Tabs.Screen
          name="revise"
          options={{ title: 'Revise', tabBarIcon: ReviseIcon }}
          listeners={({ navigation }) => ({
            // The tab bar reopens a tab with its last params, and a deck's Revise button leaves its deck there.
            tabPress: (event) => {
              event.preventDefault();
              navigation.navigate('revise');
            },
          })}
        />
        <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: ProfileIcon }} />
      </Tabs>
    </View>
  );
}

/** + in a row of its own between the tab and the tab bar, so nothing in the tab is ever under it. */
function PlusRow() {
  const colors = useColors();
  const newNote = useNewNote();

  return (
    <View style={[styles.plusRow, { backgroundColor: colors.background }]}>
      <View style={styles.beside}>
        <CannotSync />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="New note"
        onPress={newNote}
        style={[styles.plus, { backgroundColor: colors.plus, shadowColor: colors.shadow }]}
      >
        <PlusIcon color={colors.onPlus} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  plusRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    paddingTop: 8,
    paddingBottom: 16,
    paddingHorizontal: 20,
  },
  beside: {
    flex: 1,
  },
  plus: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 1,
    shadowRadius: 10,
    elevation: 8,
  },
});

import { Tabs } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DecksIcon, HomeIcon, PlusIcon, ProfileIcon, ReviseIcon } from '@/components/icons';
import { phoneTabBarHeight, TabBar } from '@/components/TabBar';
import { useNewNote } from '@/studyAi/newNote';
import { CannotSync } from '@/sync/CannotSync';
import { useColors, useIsTablet } from '@/theme';

export default function TabsLayout() {
  const colors = useColors();
  const isTablet = useIsTablet();
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      <Tabs
        tabBar={(props) => <TabBar {...props} />}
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
      {!isTablet && <PlusButton />}
      {!isTablet && <CannotSync style={[styles.cannotSync, { bottom: phoneTabBarHeight(insets.bottom) + 16 }]} />}
    </View>
  );
}

function PlusButton() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const newNote = useNewNote();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="New note"
      onPress={newNote}
      style={[
        styles.plus,
        {
          bottom: phoneTabBarHeight(insets.bottom) + 16,
          backgroundColor: colors.plus,
          shadowColor: colors.shadow,
        },
      ]}
    >
      <PlusIcon color={colors.onPlus} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  // It stops short of the plus button.
  cannotSync: {
    position: 'absolute',
    left: 20,
    right: 92,
  },
  plus: {
    position: 'absolute',
    right: 20,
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

import { Tabs } from 'expo-router/js-tabs';
import { StyleSheet, View } from 'react-native';

import { DecksIcon, HomeIcon, ProfileIcon, ReviseIcon } from '@/components/icons';
import { TabBar } from '@/components/TabBar';
import { useColors, useIsTablet } from '@/theme';

export default function TabsLayout() {
  const colors = useColors();
  const isTablet = useIsTablet();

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
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});

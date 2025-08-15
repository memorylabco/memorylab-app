import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Drawer } from 'expo-router/drawer';
import React from 'react';
import CustomDrawerContent from '../../src/components/navigation/CustomDrawerContent';

const PRIMARY_COLOR = 'rgb(251, 167, 59)';

export default function DrawerLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Drawer
        drawerContent={(props) => <CustomDrawerContent {...props} />}
        screenOptions={{
          headerStyle: {
            backgroundColor: PRIMARY_COLOR,
          },
          headerTintColor: '#fff',
          headerTitleStyle: {
            fontWeight: '600',
            fontSize: 18,
            fontFamily: 'System',
          },
          drawerStyle: {
            backgroundColor: '#fff',
            width: 280,
          },
        }}
      >
        <Drawer.Screen
          name="discover"
          options={{
            title: 'Discover',
            headerTitle: 'Memory Lab',
          }}
        />
        <Drawer.Screen
          name="notes"
          options={{
            title: 'Notes',
            headerTitle: 'My Notes',
          }}
        />
        <Drawer.Screen
          name="revision"
          options={{
            title: 'Revision',
            headerTitle: 'Revision Mode',
          }}
        />
      </Drawer>
    </GestureHandlerRootView>
  );
}
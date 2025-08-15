import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
} from 'react-native';
import { DrawerContentScrollView } from '@react-navigation/drawer';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import config from '../../config';

const PRIMARY_COLOR = 'rgb(251, 167, 59)';

const CustomDrawerContent = (props) => {
  const router = useRouter();

  const menuItems = [
    {
      text: 'Discover',
      icon: 'home',
      path: '/(drawer)/discover',
      routeName: 'discover'
    },
    {
      text: 'Notes',
      icon: 'document-text',
      path: '/(drawer)/notes',
      routeName: 'notes'
    },
    {
      text: 'Revision',
      icon: 'school',
      path: '/(drawer)/revision',
      routeName: 'revision'
    }
  ];

  const handleNavigation = (path) => {
    router.push(path);
    // Close drawer after navigation
    if (props.navigation) {
      props.navigation.closeDrawer();
    }
  };

  const isActiveRoute = (routeName) => {
    return props.state?.routeNames[props.state?.index] === routeName;
  };

  return (
    <SafeAreaView style={styles.container}>
      <DrawerContentScrollView {...props} contentContainerStyle={styles.scrollContainer}>
        {/* Header with app name */}
        <View style={styles.header}>
          <Text style={styles.appName}>{config.appName}</Text>
        </View>

        {/* Divider */}
        <View style={styles.divider} />

        {/* Navigation Menu */}
        <View style={styles.menuContainer}>
          {menuItems.map((item) => {
            const isActive = isActiveRoute(item.routeName);
            return (
              <TouchableOpacity
                key={item.text}
                style={[
                  styles.menuItem,
                  isActive && styles.activeMenuItem
                ]}
                onPress={() => handleNavigation(item.path)}
              >
                <View style={styles.menuItemContent}>
                  <Ionicons 
                    name={item.icon} 
                    size={24} 
                    color={isActive ? PRIMARY_COLOR : '#666'} 
                    style={styles.menuIcon}
                  />
                  <Text 
                    style={[
                      styles.menuText,
                      isActive && styles.activeMenuText
                    ]}
                  >
                    {item.text}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </DrawerContentScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  scrollContainer: {
    flex: 1,
  },
  header: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appName: {
    fontSize: 24,
    fontWeight: 'bold',
    color: PRIMARY_COLOR,
    fontFamily: 'System',
    textAlign: 'center',
  },
  divider: {
    height: 1,
    backgroundColor: '#e0e0e0',
    marginHorizontal: 0,
  },
  menuContainer: {
    paddingTop: 16,
    flex: 1,
  },
  menuItem: {
    marginHorizontal: 8,
    marginVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  activeMenuItem: {
    backgroundColor: 'rgba(251, 167, 59, 0.1)',
  },
  menuItemContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
  },
  menuIcon: {
    marginRight: 16,
    width: 24,
  },
  menuText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#333',
    fontFamily: 'System',
  },
  activeMenuText: {
    color: PRIMARY_COLOR,
    fontWeight: '600',
  },
});

export default CustomDrawerContent;
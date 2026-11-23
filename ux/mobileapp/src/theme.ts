import { useColorScheme, useWindowDimensions } from 'react-native';

// The packages' index imports expo-font, which npm installs beside the app, out of reach of the hoisted packages.
export const fontAssets = {
  OpenSans_400Regular: require('@expo-google-fonts/open-sans/400Regular/OpenSans_400Regular.ttf'),
  OpenSans_600SemiBold: require('@expo-google-fonts/open-sans/600SemiBold/OpenSans_600SemiBold.ttf'),
  OpenSans_700Bold: require('@expo-google-fonts/open-sans/700Bold/OpenSans_700Bold.ttf'),
  PlusJakartaSans_700Bold: require('@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf'),
  PlusJakartaSans_800ExtraBold: require('@expo-google-fonts/plus-jakarta-sans/800ExtraBold/PlusJakartaSans_800ExtraBold.ttf'),
};

export const fonts = {
  display: 'PlusJakartaSans_800ExtraBold',
  heading: 'PlusJakartaSans_700Bold',
  body: 'OpenSans_400Regular',
  bodySemiBold: 'OpenSans_600SemiBold',
  bodyBold: 'OpenSans_700Bold',
} as const;

export type Colors = {
  background: string;
  ink: string;
  secondary: string;
  card: string;
  border: string;
  accent: string;
  accentTint: string;
  onAccentTint: string;
  link: string;
  tabBar: string;
  plus: string;
  onPlus: string;
  shadow: string;
};

export const light: Colors = {
  background: '#F6F5F2',
  ink: '#1C1A17',
  secondary: '#5E5850',
  card: '#FFFFFF',
  border: '#E4E0D9',
  accent: '#FBA73B',
  accentTint: '#FEF1DE',
  onAccentTint: '#1C1A17',
  link: '#A3560A',
  tabBar: '#FFFFFF',
  plus: '#1C1A17',
  onPlus: '#FFFFFF',
  shadow: 'rgba(28, 26, 23, 0.25)',
};

export const dark: Colors = {
  background: '#121110',
  ink: '#F3EFEA',
  secondary: '#B5ADA3',
  card: '#1E1C1A',
  border: '#34302B',
  accent: '#FBA73B',
  accentTint: '#3A2A14',
  onAccentTint: '#FBC57A',
  link: '#FBC57A',
  tabBar: '#1A1816',
  plus: '#FBA73B',
  onPlus: '#1C1A17',
  shadow: 'rgba(0, 0, 0, 0.45)',
};

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}

const tabletMinWidth = 768;

export function useIsTablet(): boolean {
  return useWindowDimensions().width >= tabletMinWidth;
}

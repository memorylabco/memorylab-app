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
  divider: string;
  sunken: string;
  chip: string;
  onChip: string;
  onAccent: string;
  picked: string;
  radio: string;
  scrim: string;
  sheetHandle: string;
  danger: string;
  dangerTint: string;
  dangerBorder: string;
  dangerFill: string;
  onDangerFill: string;
  strongBorder: string;
  body: string;
  onAccentSecondary: string;
  hero: string;
  heroBorder: string;
  onHero: string;
  onHeroSecondary: string;
  heroChip: string;
  onHeroChip: string;
  heroDot: string;
  success: string;
  onSuccess: string;
  successTint: string;
  chartNew: string;
  chartLearning: string;
  chartMature: string;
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
  divider: '#EEEAE4',
  sunken: '#ECE8E2',
  chip: '#F1EEE9',
  onChip: '#3B3631',
  onAccent: '#2A1A05',
  picked: '#FFF8EE',
  radio: '#A8A096',
  scrim: 'rgba(28, 26, 23, 0.45)',
  sheetHandle: '#D6D0C7',
  danger: '#B42318',
  dangerTint: '#FFF6F5',
  dangerBorder: '#F1CFCB',
  dangerFill: '#B42318',
  onDangerFill: '#FFFFFF',
  strongBorder: '#C9C2B8',
  body: '#3B3631',
  onAccentSecondary: '#4A3010',
  hero: '#1C1A17',
  heroBorder: '#1C1A17',
  onHero: '#FFFFFF',
  onHeroSecondary: '#CFC9C0',
  heroChip: '#2E2A25',
  onHeroChip: '#FBA73B',
  heroDot: '#2E2A25',
  success: '#2F6B3F',
  onSuccess: '#FFFFFF',
  successTint: '#E6F2E9',
  chartNew: '#E4E0D9',
  chartLearning: '#F3CF9C',
  chartMature: '#1C1A17',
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
  divider: '#2A2723',
  sunken: '#26231F',
  chip: '#2A2723',
  onChip: '#D9D2C8',
  onAccent: '#2A1A05',
  picked: '#2A2116',
  radio: '#7A7268',
  scrim: 'rgba(0, 0, 0, 0.6)',
  sheetHandle: '#4A443D',
  danger: '#FF8A7A',
  dangerTint: '#2E1A18',
  dangerBorder: '#5A2A24',
  dangerFill: '#B42318',
  onDangerFill: '#FFFFFF',
  strongBorder: '#4A443D',
  body: '#DCD6CE',
  onAccentSecondary: '#4A3010',
  hero: '#26231F',
  heroBorder: '#34302B',
  onHero: '#F3EFEA',
  onHeroSecondary: '#B5ADA3',
  heroChip: '#3A2A14',
  onHeroChip: '#FBC57A',
  heroDot: '#3A3631',
  success: '#6FBF86',
  onSuccess: '#10200F',
  successTint: '#1F3326',
  chartNew: '#4A443D',
  chartLearning: '#9A6A2C',
  chartMature: '#F3EFEA',
};

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}

const tabletMinWidth = 768;

export function useIsTablet(): boolean {
  return useWindowDimensions().width >= tabletMinWidth;
}

// Room for the tablet's sidebar, the deck list and a usable detail pane.
const splitViewMinWidth = 1072;

export function useHasSplitView(): boolean {
  return useWindowDimensions().width >= splitViewMinWidth;
}

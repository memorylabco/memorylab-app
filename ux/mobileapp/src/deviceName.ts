import { Dimensions, Platform } from 'react-native';

// Android's own least width for a tablet.
const narrowestTablet = 600;

/** What the app's text calls the device it is on, as in "on this phone". */
export function deviceName(): 'phone' | 'iPad' | 'tablet' {
  if (Platform.OS === 'ios') return Platform.isPad ? 'iPad' : 'phone';
  // The window can be a part of the screen.
  const { width, height } = Dimensions.get('screen');
  return Math.min(width, height) >= narrowestTablet ? 'tablet' : 'phone';
}
